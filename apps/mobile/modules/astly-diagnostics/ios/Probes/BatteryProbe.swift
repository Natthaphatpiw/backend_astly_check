import Foundation
import UIKit

/// iOS reports only the charge level, the charging state and Low Power Mode. Health, voltage,
/// temperature, cycle count and currents are not available to apps.
enum BatteryProbe {
  static func read(completion: @escaping (ProbeResult) -> Void) {
    DispatchQueue.main.async {
      let device = UIDevice.current
      let wasMonitoring = device.isBatteryMonitoringEnabled
      device.isBatteryMonitoringEnabled = true
      if device.batteryLevel >= 0 && device.batteryState != .unknown {
        completion(snapshot(device))
        device.isBatteryMonitoringEnabled = wasMonitoring
        return
      }
      // Right after monitoring is switched on the first values can still be unknown.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
        completion(snapshot(device))
        device.isBatteryMonitoringEnabled = wasMonitoring
      }
    }
  }

  private static func snapshot(_ device: UIDevice) -> ProbeResult {
    let level = device.batteryLevel
    let status: String
    let plugged: String
    switch device.batteryState {
    case .charging:
      status = "charging"
      // iOS does not say whether power comes from a cable, a charger or a wireless pad.
      plugged = "unknown"
    case .full:
      status = "full"
      plugged = "unknown"
    case .unplugged:
      status = "discharging"
      plugged = "none"
    default:
      status = "unknown"
      plugged = "unknown"
    }

    // batteryLevel is -1 when unknown, otherwise 0-1.
    let levelPercent: Any = level < 0 ? NSNull() : (Double(level) * 1000).rounded() / 10

    return [
      "levelPercent": levelPercent,
      "status": status,
      "plugged": plugged,
      "health": NSNull(),
      "voltageMv": NSNull(),
      "temperatureC": NSNull(),
      "technology": NSNull(),
      "cycleCount": NSNull(),
      "chargeCounterUah": NSNull(),
      "currentNowUa": NSNull(),
      "currentAverageUa": NSNull(),
      "designCapacityMah": NSNull(),
      "lowPowerMode": ProcessInfo.processInfo.isLowPowerModeEnabled,
    ]
  }
}
