import AVFoundation
import Foundation

/// Routes, microphones and output volume as AVAudioSession reports them.
enum AudioRoutingProbe {
  static func read(completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.audio.async {
      completion(readRouting())
    }
  }

  private static func readRouting() -> ProbeResult {
    let session = AVAudioSession.sharedInstance()
    let saved = AudioSessionCoordinator.save()
    defer { AudioSessionCoordinator.restore(saved) }
    let keptActive = AudioSessionCoordinator.keepActive.get()

    // The input list is only filled in for a category that can record. Setting the category
    // without activating the session does not touch the microphone.
    if !keptActive && saved.category != .playAndRecord && saved.category != .record {
      try? session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers])
    }
    let inputs = session.availableInputs ?? []
    var microphones: [ProbeResult] = []
    for port in inputs where port.portType == .builtInMic {
      for source in port.dataSources ?? [] {
        microphones.append([
          "id": source.dataSourceID.stringValue,
          "description": source.dataSourceName,
          "position": nullable(AudioPorts.sourceName(source)),
          "location": "mainbody",
        ])
      }
    }

    // outputVolume is only kept current while the session is active. An ambient session mixes
    // with other audio and needs no permission.
    if !keptActive {
      try? session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
      try? session.setActive(true)
    }
    let route = session.currentRoute
    let volume = Double(session.outputVolume)

    let routePorts = route.outputs + route.inputs + inputs
    let external = routePorts.contains { !AudioPorts.isBuiltIn($0.portType) }

    return [
      "outputs": route.outputs.map(AudioPorts.describe),
      "inputs": inputs.map(AudioPorts.describe),
      "microphones": microphones,
      // Every iPhone and iPad has a loudspeaker; only iPhones have an earpiece.
      "hasSpeaker": true,
      "hasEarpiece": DeviceModel.isPhoneHardware,
      "externalAudioConnected": external,
      "mediaVolume": volume,
      "mediaVolumeMax": 1.0,
      // iOS has no API for the ring/silent switch.
      "ringerMode": NSNull(),
    ]
  }

  /// iOS has no public API to set the media volume.
  static func setMediaVolumeResult() -> ProbeResult {
    return ["previous": NSNull(), "current": NSNull(), "max": NSNull()]
  }
}

/// Plays a signal through the speaker or the earpiece while recording the built-in microphone.
/// Uses the measurement mode, which keeps the input's signal processing to a minimum.
enum AudioCaptureProbe {
  struct Options {
    var output: String
    var signal: Data?
    var sampleRate: Double
    var channels: Int
    var inputSource: String
    var preRollMs: Double
    var postRollMs: Double
    var gain: Double
  }

  /// Lead time between scheduling playback and its start, so the start lands at a known frame.
  private static let playbackLead: TimeInterval = 0.05

  static func run(_ options: Options, completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.audio.async {
      completion(capture(options))
    }
  }

  private static func capture(_ options: Options) -> ProbeResult {
    var sampleRate = options.sampleRate
    var frames = 0
    var pcm = Data()
    var playbackStartFrame: Int?
    var inputSourceUsed: String?
    var inputDevice: ProbeResult?
    var outputDevice: ProbeResult?

    func result(_ error: String?) -> ProbeResult {
      return [
        "sampleRate": sampleRate,
        // Two built-in microphones cannot be recorded at once in measurement mode.
        "channels": 1,
        "frames": frames,
        "pcm": pcm,
        "playbackStartFrame": nullable(playbackStartFrame),
        "inputSourceUsed": nullable(inputSourceUsed),
        "inputDevice": nullable(inputDevice),
        "outputDevice": nullable(outputDevice),
        // iOS does not say which built-in microphone fed a recording.
        "activeMicrophones": NSNull(),
        "error": nullable(error),
      ]
    }

    guard MicrophonePermission.ensure() else {
      return result("permission_denied")
    }

    let playing = options.output != "none" && (options.signal?.count ?? 0) >= MemoryLayout<Float>.size
    var playerBuffer: AVAudioPCMBuffer?
    if playing {
      guard let buffer = AudioPorts.makeBuffer(signal: options.signal ?? Data(), sampleRate: options.sampleRate, gain: options.gain) else {
        return result("failed")
      }
      playerBuffer = buffer
    }
    let signalSeconds = playerBuffer.map { Double($0.frameLength) / options.sampleRate } ?? 0
    let preRoll = max(options.preRollMs, 0) / 1000
    let postRoll = max(options.postRollMs, 0) / 1000

    let session = AVAudioSession.sharedInstance()
    let saved = AudioSessionCoordinator.save()
    defer { AudioSessionCoordinator.restore(saved) }
    do {
      try session.setCategory(.playAndRecord, mode: .measurement, options: [])
      try? session.setAllowHapticsAndSystemSoundsDuringRecording(true)
      if options.sampleRate > 0 {
        try? session.setPreferredSampleRate(options.sampleRate)
      }
      try session.setActive(true)
      // Speaker: forced even when headphones are connected. Earpiece: the default output of
      // playAndRecord once the override is cleared.
      try session.overrideOutputAudioPort(options.output == "speaker" ? .speaker : .none)
    } catch {
      return result("failed")
    }
    inputSourceUsed = selectBuiltInMic(session, inputSource: options.inputSource)

    let engine = AVAudioEngine()
    let recorder = MicRecorder()
    guard recorder.install(on: engine, maxSeconds: preRoll + signalSeconds + postRoll + 3) else {
      return result("failed")
    }
    sampleRate = recorder.sampleRate

    var player: AVAudioPlayerNode?
    if let buffer = playerBuffer {
      let node = AVAudioPlayerNode()
      engine.attach(node)
      engine.connect(node, to: engine.mainMixerNode, format: buffer.format)
      player = node
    }

    engine.prepare()
    do {
      try engine.start()
    } catch {
      recorder.remove()
      return result("failed")
    }

    var error: String?
    let preRollFrames = max(1, Int(preRoll * recorder.sampleRate))
    if !recorder.wait(forFrames: preRollFrames, timeout: preRoll + 2) {
      error = "timeout"
    } else if let player, let buffer = playerBuffer {
      let played = DispatchSemaphore(value: 0)
      player.scheduleBuffer(buffer, at: nil, options: [], completionCallbackType: .dataPlayedBack) { _ in
        played.signal()
      }
      let startHostTime = mach_absolute_time() + AVAudioTime.hostTime(forSeconds: playbackLead)
      player.play(at: AVAudioTime(hostTime: startHostTime))
      playbackStartFrame = recorder.frameIndex(atHostTime: startHostTime)
        ?? (recorder.frameCount + Int(playbackLead * recorder.sampleRate))
      if played.wait(timeout: .now() + signalSeconds + 3) == .timedOut {
        error = "timeout"
      }
    }
    if error == nil {
      let postRollFrames = Int(postRoll * recorder.sampleRate)
      _ = recorder.wait(forFrames: recorder.frameCount + postRollFrames, timeout: postRoll + 2)
    }

    let route = session.currentRoute
    inputDevice = route.inputs.first.map(AudioPorts.describe)
    outputDevice = playing ? route.outputs.first.map(AudioPorts.describe) : nil

    recorder.remove()
    player?.stop()
    engine.stop()

    pcm = recorder.takeData()
    frames = pcm.count / MemoryLayout<Float>.size
    return result(error)
  }

  /// Prefers the built-in microphone over a headset and picks the data source closest to the
  /// Android input source: "camcorder" is the microphone next to the back camera, everything
  /// else the main (bottom) microphone. Returns what the session actually selected.
  static func selectBuiltInMic(_ session: AVAudioSession, inputSource: String) -> String {
    if let mic = session.availableInputs?.first(where: { $0.portType == .builtInMic }) {
      try? session.setPreferredInput(mic)
      let wanted: AVAudioSession.Orientation = inputSource == "camcorder" ? .back : .bottom
      if let source = mic.dataSources?.first(where: { $0.orientation == wanted }) {
        try? mic.setPreferredDataSource(source)
      }
    }
    let selected = session.inputDataSource ?? session.currentRoute.inputs.first?.selectedDataSource
    return "measurement:" + (AudioPorts.sourceName(selected) ?? "default")
  }
}

/// Plays a signal through the speaker or the earpiece without recording.
enum SignalPlaybackProbe {
  static func run(output: String, signal: Data, sampleRate: Double, gain: Double, completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.audio.async {
      completion(["error": nullable(play(output: output, signal: signal, sampleRate: sampleRate, gain: gain))])
    }
  }

  private static func play(output: String, signal: Data, sampleRate: Double, gain: Double) -> String? {
    guard let buffer = AudioPorts.makeBuffer(signal: signal, sampleRate: sampleRate, gain: gain) else {
      return "failed"
    }
    let seconds = Double(buffer.frameLength) / sampleRate

    let session = AVAudioSession.sharedInstance()
    let saved = AudioSessionCoordinator.save()
    defer { AudioSessionCoordinator.restore(saved) }
    do {
      // Same routing as runAudioCapture. The earpiece is only reachable from playAndRecord,
      // and the speaker override wins over connected headphones.
      try session.setCategory(.playAndRecord, mode: .measurement, options: [])
      try session.setActive(true)
      try session.overrideOutputAudioPort(output == "earpiece" ? .none : .speaker)
    } catch {
      return "failed"
    }

    let engine = AVAudioEngine()
    let player = AVAudioPlayerNode()
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: buffer.format)
    engine.prepare()
    do {
      try engine.start()
    } catch {
      return "failed"
    }
    let played = DispatchSemaphore(value: 0)
    player.scheduleBuffer(buffer, at: nil, options: [], completionCallbackType: .dataPlayedBack) { _ in
      played.signal()
    }
    player.play()
    let timedOut = played.wait(timeout: .now() + seconds + 3) == .timedOut
    player.stop()
    engine.stop()
    return timedOut ? "timeout" : nil
  }
}
