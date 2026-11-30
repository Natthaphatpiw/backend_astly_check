import AVFoundation
import CoreLocation
import CoreMotion
import CoreNFC
import CoreTelephony
import Foundation
import LocalAuthentication
import UIKit

/// Facts the OS reports about the hardware. Raw values only: whether they match the
/// specification expected for the model is decided in TypeScript.
enum DeviceInfoProbe {
  /// Keys match `DeviceInfo` in src/AstlyDiagnostics.types.ts.
  static func read(completion: @escaping (ProbeResult) -> Void) {
    // UIDevice is main-thread API; everything else is read on a background queue.
    DispatchQueue.main.async {
      let device = UIDevice.current
      let idiom = device.userInterfaceIdiom
      let systemVersion = device.systemVersion
      let hasProximity = DeviceCapabilities.probeProximitySensor()
      ProbeQueues.general.async {
        completion(build(idiom: idiom, systemVersion: systemVersion, hasProximity: hasProximity))
      }
    }
  }

  private static func build(idiom: UIUserInterfaceIdiom, systemVersion: String, hasProximity: Bool) -> ProbeResult {
    let processInfo = ProcessInfo.processInfo
    let processorCount = processInfo.processorCount
    let storage = StorageSpace.read()
    let telephony = DeviceCapabilities.hasCellularRadio()

    let deviceType: String
    switch idiom {
    case .phone:
      deviceType = "phone"
    case .pad:
      deviceType = "tablet"
    default:
      deviceType = "unknown"
    }

    return [
      "platform": "ios",
      "manufacturer": "Apple",
      "brand": "Apple",
      "model": DeviceModel.identifier,
      // iOS publishes no commercial name; TypeScript maps `model` with its own catalog.
      "marketName": NSNull(),
      "device": NSNull(),
      "product": NSNull(),
      "hardware": NSNull(),
      // `hw.model` is the board identifier, for example "D63AP".
      "board": nullable(DeviceModel.sysctlString("hw.model")),
      "osName": idiom == .pad ? "iPadOS" : "iOS",
      "osVersion": systemVersion,
      "sdkInt": NSNull(),
      "securityPatch": NSNull(),
      // OS build number, for example "22F76".
      "buildId": nullable(DeviceModel.sysctlString("kern.osversion")),
      "buildType": NSNull(),
      "buildTags": NSNull(),
      "cpuAbis": cpuAbis(),
      "processorCount": processorCount,
      // iOS hides CPU frequencies from apps: one null per core.
      "cpuMaxFreqKHz": [Any](repeating: NSNull(), count: processorCount),
      "socManufacturer": NSNull(),
      "socModel": NSNull(),
      "totalMemoryBytes": Double(processInfo.physicalMemory),
      // iOS only reports what this app may still allocate, which is not the same thing.
      "availableMemoryBytes": NSNull(),
      "totalStorageBytes": nullable(storage.total),
      "freeStorageBytes": nullable(storage.free),
      "isEmulator": DeviceModel.isEmulated,
      "deviceType": deviceType,
      "features": features(telephony: telephony, hasProximity: hasProximity),
    ]
  }

  private static func features(telephony: Bool, hasProximity: Bool) -> ProbeResult {
    let cameras = CameraInventory.read()
    let biometry = DeviceCapabilities.biometryType()
    let motion = CMMotionManager()

    return [
      "telephony": telephony,
      // Every iPhone and iPad has Wi-Fi and Bluetooth LE.
      "wifi": true,
      "bluetooth": true,
      "bluetoothLe": true,
      "nfc": DeviceCapabilities.nfcReadingAvailable(),
      "gps": DeviceCapabilities.hasGnss(),
      // Android FEATURE_CAMERA means a back camera.
      "camera": cameras.hasBack,
      "cameraFront": cameras.hasFront,
      "cameraFlash": cameras.hasBackFlash,
      "microphone": AVCaptureDevice.default(for: .audio) != nil,
      "fingerprint": biometry == .touchID,
      "face": biometry == .faceID,
      "iris": false,
      "barometer": CMAltimeter.isRelativeAltitudeAvailable(),
      "compass": CLLocationManager.headingAvailable(),
      "gyroscope": motion.isGyroAvailable,
      "proximity": hasProximity,
      // iPhones have an ambient light sensor, but iOS gives apps no access to it.
      "lightSensor": false,
    ]
  }

  private static func cpuAbis() -> [String] {
    #if arch(arm64)
    // CPU_SUBTYPE_ARM64E is 2: A12 and later run arm64e code as well as arm64.
    if DeviceModel.sysctlInt32("hw.cpusubtype") == 2 {
      return ["arm64e", "arm64"]
    }
    return ["arm64"]
    #elseif arch(x86_64)
    return ["x86_64"]
    #else
    return []
    #endif
  }
}

/// Hardware the OS does not declare directly, derived from what it does report.
enum DeviceCapabilities {
  /// True on every iPhone. On iPad, true when the OS reports a cellular service, which needs a
  /// SIM or eSIM; a cellular iPad without one reads false.
  static func hasCellularRadio() -> Bool {
    if DeviceModel.isPhoneHardware {
      return true
    }
    let info = CTTelephonyNetworkInfo()
    if let technologies = info.serviceCurrentRadioAccessTechnology, !technologies.isEmpty {
      return true
    }
    return info.dataServiceIdentifier != nil
  }

  /// Apple puts a GNSS receiver in every iPhone and every cellular iPad, and none in Wi-Fi iPads.
  static func hasGnss() -> Bool {
    return hasCellularRadio()
  }

  static func nfcReadingAvailable() -> Bool {
    return NFCTagReaderSession.readingAvailable
  }

  /// Reads the biometry type without prompting. `biometryType` is only filled in after
  /// `canEvaluatePolicy`, whatever that call returns.
  static func biometryType() -> LABiometryType {
    let context = LAContext()
    _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
    return context.biometryType
  }

  /// Turning proximity monitoring on stays off on hardware without the sensor. Must run on the
  /// main thread; restores the previous setting.
  static func probeProximitySensor() -> Bool {
    let device = UIDevice.current
    let wasEnabled = device.isProximityMonitoringEnabled
    if wasEnabled {
      return true
    }
    device.isProximityMonitoringEnabled = true
    let available = device.isProximityMonitoringEnabled
    device.isProximityMonitoringEnabled = false
    return available
  }
}

/// Capacity of the data volume. Required-reason API (disk space): reason 85F4.1 for showing it
/// to the person using the device, E174.1 for checking there is room before the storage test
/// writes. Neither the values nor anything derived from them may leave the device.
enum StorageSpace {
  static func read() -> (total: Double?, free: Double?) {
    let home = URL(fileURLWithPath: NSHomeDirectory())
    let keys: Set<URLResourceKey> = [.volumeTotalCapacityKey, .volumeAvailableCapacityForImportantUsageKey]
    guard let values = try? home.resourceValues(forKeys: keys) else {
      return (nil, nil)
    }
    let total = values.volumeTotalCapacity.map { Double($0) }
    let free = values.volumeAvailableCapacityForImportantUsage.map { Double($0) }
    return (total, free)
  }
}
