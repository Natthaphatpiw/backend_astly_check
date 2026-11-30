import AudioToolbox
import AVFoundation
import CoreHaptics
import CoreMotion
import Foundation

enum VibrationProbe {
  /// Core Haptics needs the Taptic Engine: every iPhone that runs iOS 16.4, and no iPad.
  static var supportsHaptics: Bool {
    return CHHapticEngine.capabilitiesForHardware().supportsHaptics
  }

  static func info() -> ProbeResult {
    let supported = supportsHaptics
    return ["hasVibrator": supported, "hasAmplitudeControl": supported]
  }

  private static let vibrateQueue = DispatchQueue(label: "expo.modules.astlydiagnostics.vibrate")
  /// The pattern started by `vibrate`; touched only on `vibrateQueue`.
  private static var current: HapticPatternPlayer?

  /// Starts an Android-style waveform and returns at once; the engine stops after the pattern.
  static func vibrate(pattern: [Double], completion: @escaping () -> Void) {
    vibrateQueue.async {
      current?.stop()
      current = nil
      guard supportsHaptics else {
        // Devices without Core Haptics: the system vibration, if there is a motor at all.
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        completion()
        return
      }
      let player = HapticPatternPlayer()
      do {
        let seconds = try player.start(pattern: pattern, audioSession: nil)
        current = player
        vibrateQueue.asyncAfter(deadline: .now() + seconds + 0.2) {
          if current === player {
            player.stop()
            current = nil
          }
        }
      } catch {
        player.stop()
      }
      completion()
    }
  }

  // MARK: - Capture

  struct CaptureOptions {
    var pattern: [Double]
    var recordAudio: Bool
    var recordAccelerometer: Bool
    var sampleRate: Double
  }

  private struct AccelSample {
    let timestamp: TimeInterval
    let x: Double
    let y: Double
    let z: Double
  }

  /// Baseline recorded before the pattern starts, and tail recorded after it ends.
  private static let leadIn: TimeInterval = 0.3
  private static let tail: TimeInterval = 0.4
  private static let standardGravity = 9.80665

  /// Records the microphone and the accelerometer while the pattern plays.
  static func capture(_ options: CaptureOptions, completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.audio.async {
      completion(runCapture(options))
    }
  }

  private static func runCapture(_ options: CaptureOptions) -> ProbeResult {
    let hasVibrator = supportsHaptics
    var patternStartMs: Double?
    var audioSampleRate: Double?
    var audioPcm: Data?
    var accelSamples: Data?

    func result(_ error: String?) -> ProbeResult {
      return [
        "hasVibrator": hasVibrator,
        "patternStartMs": nullable(patternStartMs),
        "audioSampleRate": nullable(audioSampleRate),
        "audioPcm": nullable(audioPcm),
        "accelSamples": nullable(accelSamples),
        "error": nullable(error),
      ]
    }

    guard hasVibrator else {
      return result("unsupported")
    }
    if options.recordAudio && !MicrophonePermission.ensure() {
      return result("permission_denied")
    }

    let session = AVAudioSession.sharedInstance()
    let saved = AudioSessionCoordinator.save()
    defer { AudioSessionCoordinator.restore(saved) }
    do {
      try session.setCategory(.playAndRecord, mode: .measurement, options: [])
      // Without this iOS mutes haptics while the microphone records.
      try session.setAllowHapticsAndSystemSoundsDuringRecording(true)
      if options.sampleRate > 0 {
        try? session.setPreferredSampleRate(options.sampleRate)
      }
      try session.setActive(true)
    } catch {
      return result("failed")
    }

    let patternSeconds = HapticPatternPlayer.duration(of: options.pattern)
    let totalSeconds = leadIn + patternSeconds + tail

    // Microphone.
    let engine = AVAudioEngine()
    var recorder: MicRecorder?
    if options.recordAudio {
      _ = AudioCaptureProbe.selectBuiltInMic(session, inputSource: "unprocessed")
      let mic = MicRecorder()
      guard mic.install(on: engine, maxSeconds: totalSeconds + 2) else {
        return result("failed")
      }
      engine.prepare()
      do {
        try engine.start()
      } catch {
        mic.remove()
        return result("failed")
      }
      recorder = mic
    }

    // Accelerometer at the highest rate CoreMotion gives (about 100 Hz).
    let motion = CMMotionManager()
    let accel = Locked([AccelSample]())
    let motionQueue = OperationQueue()
    motionQueue.maxConcurrentOperationCount = 1
    let recordingAccelerometer = options.recordAccelerometer && motion.isAccelerometerAvailable
    if recordingAccelerometer {
      motion.accelerometerUpdateInterval = 0.001
      motion.startAccelerometerUpdates(to: motionQueue) { data, _ in
        guard let data else {
          return
        }
        // m/s², with the sign flipped to Android's convention (lying face up reads +9.81 on z).
        let a = data.acceleration
        let sample = AccelSample(
          timestamp: data.timestamp,
          x: -a.x * standardGravity,
          y: -a.y * standardGravity,
          z: -a.z * standardGravity
        )
        accel.update { $0.append(sample) }
      }
    }

    let recordingStart = ProbeClock.now()
    var error: String?
    if let recorder, !recorder.wait(forFrames: 1, timeout: 2) {
      error = "timeout"
    }

    // The pattern starts after a short baseline.
    let haptics = HapticPatternPlayer()
    var patternStart: TimeInterval?
    if error == nil {
      Thread.sleep(forTimeInterval: leadIn)
      do {
        try haptics.start(pattern: options.pattern, audioSession: session)
        patternStart = ProbeClock.now()
        Thread.sleep(forTimeInterval: patternSeconds + tail)
      } catch {
        // The baseline recorded so far is still returned.
        patternStart = nil
      }
    }
    haptics.stop()

    if recordingAccelerometer {
      motion.stopAccelerometerUpdates()
      motionQueue.waitUntilAllOperationsAreFinished()
    }
    if let recorder {
      recorder.remove()
      engine.stop()
    }

    // Times are relative to the first audio frame when audio was recorded.
    let origin = recorder?.startUptime ?? recordingStart
    if let patternStart {
      patternStartMs = ProbeClock.ms(from: origin, to: patternStart)
    } else if error == nil {
      error = "failed"
    }
    if let recorder {
      audioSampleRate = recorder.sampleRate
      audioPcm = recorder.takeData()
    }
    if recordingAccelerometer {
      let samples = accel.get()
      var records = Float32Records(width: 4, reserveRecords: samples.count)
      for sample in samples {
        records.append([ProbeClock.ms(from: origin, to: sample.timestamp), sample.x, sample.y, sample.z])
      }
      accelSamples = records.data
    }
    return result(error)
  }
}

/// Plays Android-style waveforms (off, on, off, on, ... in ms, starting with off) as continuous
/// Core Haptics events at full intensity.
final class HapticPatternPlayer {
  private var engine: CHHapticEngine?
  private var player: CHHapticPatternPlayer?

  /// Core Haptics limits a continuous event to 30 seconds.
  private static let maxEventSeconds = 30.0

  static func duration(of pattern: [Double]) -> TimeInterval {
    return pattern.reduce(0) { $0 + max($1, 0) } / 1000
  }

  /// Starts the pattern now. Returns its length in seconds.
  @discardableResult
  func start(pattern: [Double], audioSession: AVAudioSession?) throws -> TimeInterval {
    var events: [CHHapticEvent] = []
    var time: TimeInterval = 0
    for (index, value) in pattern.enumerated() {
      let seconds = max(value, 0) / 1000
      if index % 2 == 1 && seconds > 0 {
        events.append(CHHapticEvent(
          eventType: .hapticContinuous,
          parameters: [
            CHHapticEventParameter(parameterID: .hapticIntensity, value: 1.0),
            CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.5),
          ],
          relativeTime: time,
          duration: min(seconds, HapticPatternPlayer.maxEventSeconds)
        ))
      }
      time += seconds
    }
    guard !events.isEmpty else {
      return time
    }

    let engine: CHHapticEngine
    if let audioSession {
      // Tied to the app's session, which allows haptics while recording.
      engine = try CHHapticEngine(audioSession: audioSession)
    } else {
      engine = try CHHapticEngine()
    }
    engine.playsHapticsOnly = true
    engine.isAutoShutdownEnabled = false
    try engine.start()
    let player = try engine.makePlayer(with: CHHapticPattern(events: events, parameters: []))
    try player.start(atTime: CHHapticTimeImmediate)
    self.engine = engine
    self.player = player
    return time
  }

  func stop() {
    try? player?.stop(atTime: CHHapticTimeImmediate)
    player = nil
    engine?.stop(completionHandler: nil)
    engine = nil
  }
}
