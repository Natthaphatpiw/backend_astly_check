import CoreBluetooth
import Foundation

/// Scans for Bluetooth LE advertisements and counts unique peripherals. Creating the central
/// manager shows the Bluetooth permission prompt the first time (NSBluetoothAlwaysUsageDescription).
final class BluetoothScan: NSObject, CBCentralManagerDelegate {
  /// How long to wait for the radio to report its state, which includes the permission prompt.
  private static let stateTimeout: TimeInterval = 30

  private let durationMs: Double
  private let completion: (ProbeResult) -> Void
  private let queue = DispatchQueue(label: "expo.modules.astlydiagnostics.bluetooth")
  private let once = Once()

  // Touched only on `queue`.
  private var manager: CBCentralManager?
  private var enabled: Bool?
  private var scanned = false
  private var peripherals = Set<UUID>()
  private var strongestRssi: Int?
  private var keepAlive: BluetoothScan?

  init(durationMs: Double, completion: @escaping (ProbeResult) -> Void) {
    self.durationMs = durationMs
    self.completion = completion
    super.init()
  }

  func start() {
    keepAlive = self
    queue.async {
      switch CBCentralManager.authorization {
      case .denied, .restricted:
        self.finish(error: "permission_denied")
        return
      default:
        break
      }
      // The power alert would interrupt the inspection; a disabled radio is reported instead.
      self.manager = CBCentralManager(
        delegate: self,
        queue: self.queue,
        options: [CBCentralManagerOptionShowPowerAlertKey: false]
      )
      self.queue.asyncAfter(deadline: .now() + BluetoothScan.stateTimeout) { [weak self] in
        guard let self, !self.scanned else {
          return
        }
        self.finish(error: "timeout")
      }
    }
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    switch central.state {
    case .poweredOn:
      enabled = true
      startScan(central)
    case .poweredOff:
      enabled = false
      finish(error: "disabled")
    case .unauthorized:
      finish(error: "permission_denied")
    case .unsupported:
      enabled = false
      finish(error: "unsupported")
    default:
      // .unknown and .resetting are followed by another update.
      break
    }
  }

  func centralManager(
    _ central: CBCentralManager,
    didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any],
    rssi RSSI: NSNumber
  ) {
    peripherals.insert(peripheral.identifier)
    let rssi = RSSI.intValue
    // 127 means the RSSI was not available.
    if rssi < 0 {
      strongestRssi = max(strongestRssi ?? rssi, rssi)
    }
  }

  private func startScan(_ central: CBCentralManager) {
    guard !scanned, !once.isClaimed else {
      return
    }
    scanned = true
    central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
    queue.asyncAfter(deadline: .now() + max(durationMs, 0) / 1000) { [weak self] in
      self?.finish(error: nil)
    }
  }

  private func finish(error: String?) {
    guard once.claim() else {
      return
    }
    if let manager {
      if manager.isScanning {
        manager.stopScan()
      }
      manager.delegate = nil
    }
    manager = nil
    completion([
      "feature": true,
      "leFeature": true,
      "enabled": nullable(enabled),
      "scanned": scanned,
      "deviceCount": peripherals.count,
      "strongestRssiDbm": nullable(strongestRssi),
      "error": nullable(error),
    ])
    keepAlive = nil
  }
}
