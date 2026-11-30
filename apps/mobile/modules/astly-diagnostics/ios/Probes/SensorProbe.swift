import CoreMotion
import Foundation
import UIKit

/// Raw CoreMotion sensors plus the proximity sensor. Units match the Android probes:
/// accelerometer m/s² (sign flipped to Android's convention, face up reads +9.81 on z),
/// gyroscope rad/s, magnetometer µT (uncalibrated), barometer hPa, proximity cm (0 near, 5 far).
/// iOS gives apps no ambient light sensor, gravity or rotation vector sensor here.
enum SensorProbe {
  static let standardGravity = 9.80665
  /// Android reports a covered proximity sensor as 0 cm and an uncovered one as its range.
  static let proximityNear = 0.0
  static let proximityFar = 5.0

  static func name(_ kind: String) -> String {
    switch kind {
    case "accelerometer":
      return "Accelerometer"
    case "gyroscope":
      return "Gyroscope"
    case "magnetometer":
      return "Magnetometer"
    case "barometer":
      return "Barometer"
    case "proximity":
      return "Proximity"
    default:
      return kind
    }
  }

  static func list(completion: @escaping ([ProbeResult]) -> Void) {
    DispatchQueue.main.async {
      let hasProximity = DeviceCapabilities.probeProximitySensor()
      let motion = CMMotionManager()
      var kinds: [String] = []
      if motion.isAccelerometerAvailable {
        kinds.append("accelerometer")
      }
      if motion.isGyroAvailable {
        kinds.append("gyroscope")
      }
      if motion.isMagnetometerAvailable {
        kinds.append("magnetometer")
      }
      if CMAltimeter.isRelativeAltitudeAvailable() {
        kinds.append("barometer")
      }
      if hasProximity {
        kinds.append("proximity")
      }
      completion(kinds.map { kind in
        [
          "kind": kind,
          "name": name(kind),
          "vendor": NSNull(),
          "maxRange": kind == "proximity" ? proximityFar as Any : NSNull(),
          "resolution": NSNull(),
          "minDelayUs": NSNull(),
          "isWakeUp": NSNull(),
        ]
      })
    }
  }

  /// Converts one CoreMotion reading into the values the contract expects.
  static func accelerometerValues(_ data: CMAccelerometerData) -> [Double] {
    let a = data.acceleration
    return [-a.x * standardGravity, -a.y * standardGravity, -a.z * standardGravity]
  }

  static func gyroscopeValues(_ data: CMGyroData) -> [Double] {
    let r = data.rotationRate
    return [r.x, r.y, r.z]
  }

  static func magnetometerValues(_ data: CMMagnetometerData) -> [Double] {
    let m = data.magneticField
    return [m.x, m.y, m.z]
  }

  /// CMAltimeter reports kPa.
  static func barometerHpa(_ data: CMAltitudeData) -> Double {
    return data.pressure.doubleValue * 10
  }

  static func proximityValue() -> Double {
    return UIDevice.current.proximityState ? proximityNear : proximityFar
  }
}

/// Proximity monitoring is shared between the recorder and the stream; it stays on while
/// either uses it. Main thread only.
enum ProximityUsers {
  private static var count = 0

  /// Turns monitoring on. False when the device has no proximity sensor.
  static func acquire() -> Bool {
    let device = UIDevice.current
    if count == 0 {
      device.isProximityMonitoringEnabled = true
      guard device.isProximityMonitoringEnabled else {
        return false
      }
    }
    count += 1
    return true
  }

  static func release() {
    guard count > 0 else {
      return
    }
    count -= 1
    if count == 0 {
      UIDevice.current.isProximityMonitoringEnabled = false
    }
  }
}

/// Records the requested sensors for a fixed time. Each recording is Float32 little-endian
/// records of [tMs, v0, v1, v2], with tMs relative to the start of the call.
final class SensorRecorder {
  private let kinds: [String]
  private let durationMs: Double
  private let rateHz: Double
  private let completion: ([ProbeResult]) -> Void

  private let motion = CMMotionManager()
  private let altimeter = CMAltimeter()
  private let motionQueue = OperationQueue()
  private let records = Locked([String: Float32Records]())
  private var proximityObserver: NSObjectProtocol?
  private var start: TimeInterval = 0
  private var keepAlive: SensorRecorder?

  init(kinds: [String], durationMs: Double, rateHz: Double, completion: @escaping ([ProbeResult]) -> Void) {
    self.kinds = kinds
    self.durationMs = durationMs
    self.rateHz = rateHz
    self.completion = completion
    motionQueue.maxConcurrentOperationCount = 1
  }

  func run() {
    keepAlive = self
    // Proximity needs the main thread; it is set up first, the rest follows from there.
    DispatchQueue.main.async {
      self.start = ProbeClock.now()
      if self.kinds.contains("proximity") {
        self.startProximity()
      }
      self.startMotion()
      ProbeQueues.general.asyncAfter(deadline: .now() + max(self.durationMs, 0) / 1000) {
        self.finish()
      }
    }
  }

  private func append(_ kind: String, _ timestamp: TimeInterval, _ values: [Double]) {
    let tMs = ProbeClock.ms(from: start, to: timestamp)
    records.update { all in
      all[kind]?.append([tMs] + values)
    }
  }

  private func startMotion() {
    let interval = 1 / min(max(rateHz, 1), 1000)
    let wanted = Set(kinds)
    var initial: [String: Float32Records] = [:]
    let expected = Int(max(durationMs, 0) / 1000 * min(max(rateHz, 1), 1000)) + 16

    if wanted.contains("accelerometer") && motion.isAccelerometerAvailable {
      initial["accelerometer"] = Float32Records(width: 4, reserveRecords: expected)
    }
    if wanted.contains("gyroscope") && motion.isGyroAvailable {
      initial["gyroscope"] = Float32Records(width: 4, reserveRecords: expected)
    }
    if wanted.contains("magnetometer") && motion.isMagnetometerAvailable {
      initial["magnetometer"] = Float32Records(width: 4, reserveRecords: expected)
    }
    if wanted.contains("barometer") && CMAltimeter.isRelativeAltitudeAvailable() {
      initial["barometer"] = Float32Records(width: 4)
    }
    records.update { all in
      for (kind, value) in initial {
        all[kind] = value
      }
    }

    if initial["accelerometer"] != nil {
      motion.accelerometerUpdateInterval = interval
      motion.startAccelerometerUpdates(to: motionQueue) { [weak self] data, _ in
        guard let self, let data else {
          return
        }
        self.append("accelerometer", data.timestamp, SensorProbe.accelerometerValues(data))
      }
    }
    if initial["gyroscope"] != nil {
      motion.gyroUpdateInterval = interval
      motion.startGyroUpdates(to: motionQueue) { [weak self] data, _ in
        guard let self, let data else {
          return
        }
        self.append("gyroscope", data.timestamp, SensorProbe.gyroscopeValues(data))
      }
    }
    if initial["magnetometer"] != nil {
      motion.magnetometerUpdateInterval = interval
      motion.startMagnetometerUpdates(to: motionQueue) { [weak self] data, _ in
        guard let self, let data else {
          return
        }
        self.append("magnetometer", data.timestamp, SensorProbe.magnetometerValues(data))
      }
    }
    if initial["barometer"] != nil {
      // The altimeter has its own fixed rate, about 1 Hz. It needs Motion & Fitness permission.
      altimeter.startRelativeAltitudeUpdates(to: motionQueue) { [weak self] data, _ in
        guard let self, let data else {
          return
        }
        self.append("barometer", data.timestamp, [SensorProbe.barometerHpa(data)])
      }
    }
  }

  /// Main thread.
  private func startProximity() {
    guard ProximityUsers.acquire() else {
      return
    }
    records.update { $0["proximity"] = Float32Records(width: 4) }
    append("proximity", ProbeClock.now(), [SensorProbe.proximityValue()])
    proximityObserver = NotificationCenter.default.addObserver(
      forName: UIDevice.proximityStateDidChangeNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.append("proximity", ProbeClock.now(), [SensorProbe.proximityValue()])
    }
  }

  private func finish() {
    motion.stopAccelerometerUpdates()
    motion.stopGyroUpdates()
    motion.stopMagnetometerUpdates()
    altimeter.stopRelativeAltitudeUpdates()
    motionQueue.waitUntilAllOperationsAreFinished()

    DispatchQueue.main.async {
      if let observer = self.proximityObserver {
        NotificationCenter.default.removeObserver(observer)
        self.proximityObserver = nil
        ProximityUsers.release()
      }
      let all = self.records.get()
      var results: [ProbeResult] = []
      // In the order asked for, once per kind that this device has.
      var seen = Set<String>()
      for kind in self.kinds where !seen.contains(kind) {
        seen.insert(kind)
        guard let recording = all[kind] else {
          continue
        }
        let scalar = kind == "barometer" || kind == "proximity"
        results.append([
          "kind": kind,
          "name": SensorProbe.name(kind),
          "samples": recording.data,
          "count": recording.count,
          "valuesPerSample": scalar ? 1 : 3,
          "maxRange": kind == "proximity" ? SensorProbe.proximityFar as Any : NSNull(),
        ])
      }
      self.completion(results)
      self.keepAlive = nil
    }
  }
}

/// Streams sensor readings as `onSensorData` events, at most 20 per second per sensor.
final class SensorStream {
  private static let minInterval = 0.05

  /// Receives each reading as an `onSensorData` body. Set once, before the first start.
  var emit: ((ProbeResult) -> Void)?
  private let motion = CMMotionManager()
  private let altimeter = CMAltimeter()
  private let motionQueue = OperationQueue()
  private let lastEmit = Locked([String: TimeInterval]())
  private var proximityObserver: NSObjectProtocol?
  private var startedAt: TimeInterval = 0
  private var interval = SensorStream.minInterval

  init() {
    motionQueue.maxConcurrentOperationCount = 1
  }

  /// Main thread.
  func start(kinds: [String], rateHz: Double) {
    stop()
    startedAt = ProbeClock.now()
    interval = max(SensorStream.minInterval, 1 / max(rateHz, 0.1))
    lastEmit.set([:])
    let wanted = Set(kinds)

    if wanted.contains("accelerometer") && motion.isAccelerometerAvailable {
      motion.accelerometerUpdateInterval = interval
      motion.startAccelerometerUpdates(to: motionQueue) { [weak self] data, _ in
        guard let data else {
          return
        }
        self?.send("accelerometer", data.timestamp, SensorProbe.accelerometerValues(data))
      }
    }
    if wanted.contains("gyroscope") && motion.isGyroAvailable {
      motion.gyroUpdateInterval = interval
      motion.startGyroUpdates(to: motionQueue) { [weak self] data, _ in
        guard let data else {
          return
        }
        self?.send("gyroscope", data.timestamp, SensorProbe.gyroscopeValues(data))
      }
    }
    if wanted.contains("magnetometer") && motion.isMagnetometerAvailable {
      motion.magnetometerUpdateInterval = interval
      motion.startMagnetometerUpdates(to: motionQueue) { [weak self] data, _ in
        guard let data else {
          return
        }
        self?.send("magnetometer", data.timestamp, SensorProbe.magnetometerValues(data))
      }
    }
    if wanted.contains("barometer") && CMAltimeter.isRelativeAltitudeAvailable() {
      altimeter.startRelativeAltitudeUpdates(to: motionQueue) { [weak self] data, _ in
        guard let data else {
          return
        }
        self?.send("barometer", data.timestamp, [SensorProbe.barometerHpa(data)])
      }
    }
    if wanted.contains("proximity") && ProximityUsers.acquire() {
      send("proximity", ProbeClock.now(), [SensorProbe.proximityValue()], force: true)
      proximityObserver = NotificationCenter.default.addObserver(
        forName: UIDevice.proximityStateDidChangeNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        // Every change is sent; proximity changes are rare.
        self?.send("proximity", ProbeClock.now(), [SensorProbe.proximityValue()], force: true)
      }
    }
  }

  /// Main thread.
  func stop() {
    motion.stopAccelerometerUpdates()
    motion.stopGyroUpdates()
    motion.stopMagnetometerUpdates()
    altimeter.stopRelativeAltitudeUpdates()
    if let observer = proximityObserver {
      NotificationCenter.default.removeObserver(observer)
      proximityObserver = nil
      ProximityUsers.release()
    }
  }

  private func send(_ kind: String, _ timestamp: TimeInterval, _ values: [Double], force: Bool = false) {
    let due = lastEmit.update { last -> Bool in
      // A little slack, because updates arrive slightly early as often as late.
      if !force, let previous = last[kind], timestamp - previous < interval * 0.9 {
        return false
      }
      last[kind] = timestamp
      return true
    }
    guard due else {
      return
    }
    emit?([
      "kind": kind,
      "tMs": ProbeClock.ms(from: startedAt, to: timestamp),
      "values": values,
    ])
  }
}
