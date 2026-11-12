import Foundation

/// Reads facts the OS reports about the hardware. Raw values only: whether they match the
/// specification expected for the model is decided in TypeScript.
enum HardwareFactsProbe {
  /// Keys match `NativeHardwareFacts` in src/AstlyDiagnosticsModule.ts. Values that do not
  /// exist on iOS (SoC name, security patch) are left out; the TypeScript wrapper turns
  /// missing keys into null.
  static func read() -> [String: Any] {
    var facts: [String: Any] = [
      "modelIdentifier": modelIdentifier(),
      "processorCount": ProcessInfo.processInfo.processorCount,
      "totalMemoryBytes": Double(ProcessInfo.processInfo.physicalMemory),
      "isEmulator": isSimulator
    ]
    if let storage = totalStorageBytes() {
      facts["totalStorageBytes"] = storage
    }
    return facts
  }

  private static var isSimulator: Bool {
    #if targetEnvironment(simulator)
    return true
    #else
    return false
    #endif
  }

  /// `hw.machine`, for example "iPhone14,2". On the Simulator that field holds the host CPU,
  /// and the simulated model is published in an environment variable instead.
  private static func modelIdentifier() -> String {
    if isSimulator, let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
      return simulated
    }
    var systemInfo = utsname()
    uname(&systemInfo)
    return withUnsafePointer(to: &systemInfo.machine) { pointer in
      pointer.withMemoryRebound(to: CChar.self, capacity: Int(_SYS_NAMELEN)) { String(cString: $0) }
    }
  }

  /// Capacity of the data volume. This is a required-reason API (disk space), declared in
  /// PrivacyInfo.xcprivacy under reason 85F4.1: the value may be shown to the user but
  /// neither it nor anything derived from it may leave the device.
  private static func totalStorageBytes() -> Double? {
    let home = URL(fileURLWithPath: NSHomeDirectory())
    guard let values = try? home.resourceValues(forKeys: [.volumeTotalCapacityKey]),
          let capacity = values.volumeTotalCapacity else {
      return nil
    }
    return Double(capacity)
  }
}
