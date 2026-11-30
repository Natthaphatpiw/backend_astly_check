import AVFoundation
import Foundation

/// The app's single AVAudioSession is shared by the audio probes, the vibration capture and the
/// button monitor. Audio probes run one at a time on `ProbeQueues.audio`, save the session
/// configuration first and put it back when they finish.
enum AudioSessionCoordinator {
  struct Saved {
    let category: AVAudioSession.Category
    let mode: AVAudioSession.Mode
    let options: AVAudioSession.CategoryOptions
  }

  /// Set while the button monitor needs an active session to observe the volume.
  static let keepActive = Locked(false)

  static func save() -> Saved {
    let session = AVAudioSession.sharedInstance()
    return Saved(category: session.category, mode: session.mode, options: session.categoryOptions)
  }

  static func restore(_ saved: Saved) {
    let session = AVAudioSession.sharedInstance()
    try? session.overrideOutputAudioPort(.none)
    try? session.setPreferredInput(nil)
    if keepActive.get() {
      try? session.setCategory(saved.category, mode: saved.mode, options: saved.options)
      try? session.setActive(true)
    } else {
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      try? session.setCategory(saved.category, mode: saved.mode, options: saved.options)
    }
  }
}

enum MicrophonePermission {
  /// Asks once when undetermined. Blocks the calling background thread while the prompt is up.
  static func ensure() -> Bool {
    let session = AVAudioSession.sharedInstance()
    switch session.recordPermission {
    case .granted:
      return true
    case .denied:
      return false
    default:
      let semaphore = DispatchSemaphore(value: 0)
      let granted = Locked(false)
      session.requestRecordPermission { allowed in
        granted.set(allowed)
        semaphore.signal()
      }
      _ = semaphore.wait(timeout: .now() + 120)
      return granted.get()
    }
  }
}

/// Records mono Float32 from the current input through an AVAudioEngine input tap.
final class MicRecorder {
  private let lock = NSLock()
  private var buffer: UnsafeMutablePointer<Float>?
  private var capacity = 0
  private var frames = 0
  private var receivedAny = false
  private var firstHostTime: UInt64?
  private weak var input: AVAudioInputNode?

  private(set) var sampleRate: Double = 0

  deinit {
    buffer?.deallocate()
  }

  /// Installs the tap. Call after the session is configured and active. False when the input
  /// has no usable format, for example without microphone permission.
  func install(on engine: AVAudioEngine, maxSeconds: Double) -> Bool {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0, format.commonFormat == .pcmFormatFloat32 else {
      return false
    }
    sampleRate = format.sampleRate
    capacity = max(1, Int(maxSeconds * format.sampleRate))
    buffer = UnsafeMutablePointer<Float>.allocate(capacity: capacity)
    input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] pcm, when in
      self?.append(pcm, when: when)
    }
    self.input = input
    return true
  }

  func remove() {
    input?.removeTap(onBus: 0)
    input = nil
  }

  private func append(_ pcm: AVAudioPCMBuffer, when: AVAudioTime) {
    // Channel 0 only: the result is mono.
    guard let channel = pcm.floatChannelData?[0] else {
      return
    }
    let count = Int(pcm.frameLength)
    lock.lock()
    defer { lock.unlock() }
    if !receivedAny {
      receivedAny = true
      firstHostTime = when.isHostTimeValid ? when.hostTime : nil
    }
    guard let buffer else {
      return
    }
    let copied = min(count, capacity - frames)
    if copied > 0 {
      (buffer + frames).update(from: channel, count: copied)
      frames += copied
    }
  }

  var frameCount: Int {
    lock.lock()
    defer { lock.unlock() }
    return frames
  }

  /// Host time of the first recorded frame, when the engine reported one.
  var startHostTime: UInt64? {
    lock.lock()
    defer { lock.unlock() }
    return firstHostTime
  }

  /// Start of the recording on the `ProbeClock` timeline.
  var startUptime: TimeInterval? {
    guard let host = startHostTime else {
      return nil
    }
    return AVAudioTime.seconds(forHostTime: host)
  }

  /// Frame of the recording that corresponds to a host time.
  func frameIndex(atHostTime hostTime: UInt64) -> Int? {
    guard let first = startHostTime, sampleRate > 0 else {
      return nil
    }
    let seconds = AVAudioTime.seconds(forHostTime: hostTime) - AVAudioTime.seconds(forHostTime: first)
    return Int((seconds * sampleRate).rounded())
  }

  /// Waits until at least `target` frames are recorded. False on timeout.
  func wait(forFrames target: Int, timeout: TimeInterval) -> Bool {
    let deadline = ProbeClock.now() + timeout
    while frameCount < target {
      if ProbeClock.now() > deadline {
        return false
      }
      Thread.sleep(forTimeInterval: 0.005)
    }
    return true
  }

  /// The recording as little-endian Float32 bytes.
  func takeData() -> Data {
    lock.lock()
    defer { lock.unlock() }
    guard let buffer else {
      return Data()
    }
    return float32Data(buffer, count: frames)
  }
}

enum AudioPorts {
  static func describe(_ port: AVAudioSessionPortDescription) -> ProbeResult {
    var channelCounts: [Int] = []
    if let channels = port.channels, !channels.isEmpty {
      channelCounts.append(channels.count)
    }
    return [
      "kind": kind(port.portType),
      "name": port.portName,
      // Bluetooth port UIDs contain the device address; it is left out on purpose.
      "address": NSNull(),
      "channelCounts": channelCounts,
    ]
  }

  static func kind(_ type: AVAudioSession.Port) -> String {
    switch type {
    case .builtInSpeaker:
      return "builtin_speaker"
    case .builtInReceiver:
      return "builtin_earpiece"
    case .builtInMic:
      return "builtin_mic"
    case .headsetMic:
      return "wired_headset"
    case .headphones:
      return "wired_headphones"
    case .usbAudio:
      return "usb"
    case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE:
      return "bluetooth"
    case .HDMI:
      return "hdmi"
    default:
      return "other"
    }
  }

  static func isBuiltIn(_ type: AVAudioSession.Port) -> Bool {
    return type == .builtInSpeaker || type == .builtInReceiver || type == .builtInMic
  }

  /// Name of a data source for results, for example "bottom" or "back".
  static func sourceName(_ source: AVAudioSessionDataSourceDescription?) -> String? {
    guard let source else {
      return nil
    }
    if let orientation = source.orientation {
      return orientation.rawValue.lowercased()
    }
    return source.dataSourceName
  }

  /// Mono Float32 little-endian bytes as a player buffer, scaled by `gain`.
  static func makeBuffer(signal: Data, sampleRate: Double, gain: Double) -> AVAudioPCMBuffer? {
    let frames = signal.count / MemoryLayout<Float>.size
    guard
      frames > 0,
      sampleRate > 0,
      let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false),
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames)),
      let channel = buffer.floatChannelData?[0]
    else {
      return nil
    }
    // memcpy, because the bytes from JavaScript need not be 4-byte aligned.
    signal.withUnsafeBytes { raw in
      if let base = raw.baseAddress {
        memcpy(channel, base, frames * MemoryLayout<Float>.size)
      }
    }
    let scale = Float(min(max(gain, 0), 1))
    if scale != 1 {
      for index in 0..<frames {
        channel[index] *= scale
      }
    }
    buffer.frameLength = AVAudioFrameCount(frames)
    return buffer
  }
}
