import Foundation
import LocalAuthentication
import MachO

/// Jailbreak and hooking signals. Each entry is a fact that was observed (a file that exists, a
/// library that is loaded); weighing them is TypeScript's job.
enum IntegrityProbe {
  /// Files and folders that a stock iOS install does not have.
  private static let jailbreakPaths = [
    "/Applications/Cydia.app",
    "/Applications/Sileo.app",
    "/Applications/Zebra.app",
    "/Applications/blackra1n.app",
    "/Library/MobileSubstrate/MobileSubstrate.dylib",
    "/Library/MobileSubstrate/DynamicLibraries",
    "/bin/bash",
    "/usr/sbin/sshd",
    "/usr/bin/ssh",
    "/usr/libexec/cydia",
    "/usr/libexec/sftp-server",
    "/etc/apt",
    "/private/var/lib/apt",
    "/private/var/lib/cydia",
    "/private/var/stash",
    "/private/var/mobile/Library/SBSettings/Themes",
    "/var/jb",
    "/var/binpack",
    "/.installed_unc0ver",
    "/.bootstrapped_electra",
  ]

  /// Substrings of loaded library paths that belong to hooking or instrumentation tools.
  private static let hookLibraryMarkers = [
    "frida",
    "cynject",
    "libcycript",
    "mobilesubstrate",
    "substrateloader",
    "substrateinserter",
    "libsubstitute",
    "substitute-loader",
    "libhooker",
    "ellekit",
    "tweakinject",
    "sslkillswitch",
    "systemhook",
  ]

  static func read() -> ProbeResult {
    var emulatorSignals: [String] = []
    if DeviceModel.isSimulator {
      emulatorSignals.append("target_environment_simulator")
      if ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] != nil {
        emulatorSignals.append("env_SIMULATOR_MODEL_IDENTIFIER")
      }
    }
    if ProcessInfo.processInfo.isiOSAppOnMac {
      emulatorSignals.append("ios_app_on_mac")
    }
    if ProcessInfo.processInfo.isMacCatalystApp {
      emulatorSignals.append("mac_catalyst")
    }

    // macOS has several of these paths (bash, ssh), so they are only checked on iOS itself.
    let fileManager = FileManager.default
    let rootPaths = DeviceModel.isOnMac ? [] : jailbreakPaths.filter { fileManager.fileExists(atPath: $0) }

    return [
      "emulator": DeviceModel.isEmulated,
      "emulatorSignals": emulatorSignals,
      "rootPaths": rootPaths,
      // Android only.
      "testKeys": false,
      "verifiedBootState": NSNull(),
      "bootloaderLocked": NSNull(),
      "debuggableBuild": NSNull(),
      "adbEnabled": NSNull(),
      "developerOptionsEnabled": NSNull(),
      "hookSignals": hookSignals(),
    ]
  }

  private static func hookSignals() -> [String] {
    var signals: [String] = []
    let imageCount = _dyld_image_count()
    for index in 0..<imageCount {
      guard let cName = _dyld_get_image_name(index) else {
        continue
      }
      let path = String(cString: cName)
      let lowered = path.lowercased()
      if hookLibraryMarkers.contains(where: { lowered.contains($0) }) {
        let name = (path as NSString).lastPathComponent
        if !signals.contains(name) {
          signals.append(name)
        }
      }
    }
    if let inserted = ProcessInfo.processInfo.environment["DYLD_INSERT_LIBRARIES"], !inserted.isEmpty {
      signals.append("env_DYLD_INSERT_LIBRARIES")
    }
    return signals
  }
}

/// iOS exposes no device-admin, kiosk or MDM-restriction data to apps. Only whether a passcode
/// is set can be read.
enum LockSignalsProbe {
  static func read() -> ProbeResult {
    return [
      "supported": false,
      "activeAdmins": [Any](),
      // The Android 14 kiosk API does not exist here.
      "kioskApps": NSNull(),
      "userRestrictions": [String: Bool](),
      "deviceSecure": nullable(deviceSecure()),
      // Apps cannot list other apps, read carrier lock or see management state on iOS.
      "installedLockApps": [Any](),
      "vendorProps": [String: String](),
      "organizationOwned": NSNull(),
      "telephony": false,
      "simStates": [String](),
    ]
  }

  /// True when a passcode is set, false when the OS says none is, null otherwise. Never prompts.
  private static func deviceSecure() -> Bool? {
    let context = LAContext()
    var error: NSError?
    if context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) {
      return true
    }
    if let error, error.domain == LAErrorDomain, error.code == LAError.passcodeNotSet.rawValue {
      return false
    }
    return nil
  }
}
