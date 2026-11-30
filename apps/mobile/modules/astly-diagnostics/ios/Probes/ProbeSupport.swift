import Foundation

#if !_endian(little)
#error("AstlyDiagnostics copies Float32 samples in native byte order and assumes a little-endian CPU.")
#endif

/// Result dictionaries cross the bridge as `[String: Any]`. ExpoModulesCore turns `NSNull` into
/// JavaScript `null`, `Data` into a `Uint8Array`, and nested arrays and dictionaries as expected.
typealias ProbeResult = [String: Any]

/// Swift `nil` as JavaScript `null`, so every key of a result is present.
func nullable<T>(_ value: T?) -> Any {
  if let value {
    return value
  }
  return NSNull()
}

/// Monotonic seconds. `ProcessInfo.systemUptime` uses the same clock as CoreMotion timestamps and
/// AVFoundation host times, so samples from all of them line up.
///
/// Required-reason API (system boot time, reason 35F9.1 in PrivacyInfo.xcprivacy): it is only
/// used to measure time between events inside the app.
enum ProbeClock {
  static func now() -> TimeInterval {
    return ProcessInfo.processInfo.systemUptime
  }

  static func ms(since start: TimeInterval) -> Double {
    return (now() - start) * 1000
  }

  static func ms(from start: TimeInterval, to end: TimeInterval) -> Double {
    return (end - start) * 1000
  }
}

/// Lets exactly one of several racing paths (completion, timeout, error) finish a probe.
final class Once {
  private let lock = NSLock()
  private var claimed = false

  /// True for the first caller only.
  func claim() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if claimed {
      return false
    }
    claimed = true
    return true
  }

  var isClaimed: Bool {
    lock.lock()
    defer { lock.unlock() }
    return claimed
  }
}

/// A value shared between threads.
final class Locked<Value> {
  private let lock = NSLock()
  private var value: Value

  init(_ value: Value) {
    self.value = value
  }

  func get() -> Value {
    lock.lock()
    defer { lock.unlock() }
    return value
  }

  func set(_ newValue: Value) {
    lock.lock()
    value = newValue
    lock.unlock()
  }

  @discardableResult
  func update<R>(_ body: (inout Value) -> R) -> R {
    lock.lock()
    defer { lock.unlock() }
    return body(&value)
  }
}

/// Float32 records that travel to JavaScript as little-endian bytes.
struct Float32Records {
  private(set) var values: [Float] = []
  let width: Int

  init(width: Int, reserveRecords: Int = 0) {
    self.width = width
    if reserveRecords > 0 {
      values.reserveCapacity(reserveRecords * width)
    }
  }

  var count: Int {
    return width == 0 ? 0 : values.count / width
  }

  mutating func append(_ record: [Double]) {
    for index in 0..<width {
      values.append(index < record.count ? Float(record[index]) : 0)
    }
  }

  var data: Data {
    return values.withUnsafeBufferPointer { Data(buffer: $0) }
  }
}

/// Copies Float32 samples into a `Data` without going through an array of numbers.
func float32Data(_ pointer: UnsafePointer<Float>, count: Int) -> Data {
  guard count > 0 else {
    return Data()
  }
  return Data(bytes: pointer, count: count * MemoryLayout<Float>.size)
}

/// Every probe that blocks while it waits runs on its own queue, never on the main thread and
/// never on the serial queue ExpoModulesCore shares between all modules.
enum ProbeQueues {
  static let compute = DispatchQueue(label: "expo.modules.astlydiagnostics.compute", qos: .userInitiated)
  static let audio = DispatchQueue(label: "expo.modules.astlydiagnostics.audio", qos: .userInitiated)
  static let general = DispatchQueue(label: "expo.modules.astlydiagnostics.general", qos: .userInitiated, attributes: .concurrent)
}

/// Raw model identifier: `hw.machine` ("iPhone14,2"). On the Simulator that field holds the host
/// CPU, and the simulated model is published in an environment variable instead.
enum DeviceModel {
  static let isSimulator: Bool = {
    #if targetEnvironment(simulator)
    return true
    #else
    return false
    #endif
  }()

  /// An iPhone or iPad app running on a Mac ("Designed for iPad", or Mac Catalyst). Hardware
  /// readings there say nothing about a phone.
  static let isOnMac: Bool = {
    let info = ProcessInfo.processInfo
    return info.isMacCatalystApp || info.isiOSAppOnMac
  }()

  static var isEmulated: Bool {
    return isSimulator || isOnMac
  }

  static let identifier: String = {
    if isSimulator, let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
      return simulated
    }
    var systemInfo = utsname()
    uname(&systemInfo)
    return withUnsafePointer(to: &systemInfo.machine) { pointer in
      pointer.withMemoryRebound(to: CChar.self, capacity: Int(_SYS_NAMELEN)) { String(cString: $0) }
    }
  }()

  /// Every iPhone has a cellular modem, GNSS, an earpiece and a proximity sensor.
  static var isPhoneHardware: Bool {
    return identifier.hasPrefix("iPhone")
  }

  static func sysctlString(_ name: String) -> String? {
    var size = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 0 else {
      return nil
    }
    var buffer = [CChar](repeating: 0, count: size + 1)
    guard sysctlbyname(name, &buffer, &size, nil, 0) == 0 else {
      return nil
    }
    let text = buffer.withUnsafeBufferPointer { String(cString: $0.baseAddress!) }
    return text.isEmpty ? nil : text
  }

  static func sysctlInt32(_ name: String) -> Int32? {
    var value: Int32 = 0
    var size = MemoryLayout<Int32>.size
    guard sysctlbyname(name, &value, &size, nil, 0) == 0 else {
      return nil
    }
    return value
  }
}
