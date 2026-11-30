import CoreLocation
import Foundation

/// Location fixes for `durationMs`. iOS shows apps no satellites, and a fix may come from Wi-Fi
/// or cell towers, so this reports only time to first fix and the best accuracy. Coordinates are
/// never read into the result.
final class GnssSampler: NSObject, CLLocationManagerDelegate {
  /// How long to wait for the user to answer the permission prompt.
  private static let authorizationTimeout: TimeInterval = 60

  private let durationMs: Double
  private let completion: (ProbeResult) -> Void
  private let once = Once()

  // Touched only on the main thread, where the manager delivers its callbacks.
  private var manager: CLLocationManager?
  private var providerEnabled = false
  private var requestedAuthorization = false
  private var updating = false
  private var updatesStart: TimeInterval = 0
  private var updatesStartDate = Date()
  private var firstFixMs: Double?
  private var bestAccuracyM: Double?
  private var reducedAccuracy = false
  private var keepAlive: GnssSampler?

  init(durationMs: Double, completion: @escaping (ProbeResult) -> Void) {
    self.durationMs = durationMs
    self.completion = completion
    super.init()
  }

  func start() {
    keepAlive = self
    // locationServicesEnabled() can block, so it is read off the main thread.
    ProbeQueues.general.async {
      let servicesEnabled = CLLocationManager.locationServicesEnabled()
      DispatchQueue.main.async {
        self.begin(servicesEnabled: servicesEnabled)
      }
    }
  }

  private func begin(servicesEnabled: Bool) {
    providerEnabled = servicesEnabled
    guard servicesEnabled else {
      finish(error: "disabled")
      return
    }
    let manager = CLLocationManager()
    manager.desiredAccuracy = kCLLocationAccuracyBest
    manager.distanceFilter = kCLDistanceFilterNone
    manager.delegate = self
    self.manager = manager
    handleAuthorization(manager)

    DispatchQueue.main.asyncAfter(deadline: .now() + GnssSampler.authorizationTimeout) { [weak self] in
      guard let self, !self.updating else {
        return
      }
      self.finish(error: "timeout")
    }
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    handleAuthorization(manager)
  }

  private func handleAuthorization(_ manager: CLLocationManager) {
    guard !once.isClaimed else {
      return
    }
    switch manager.authorizationStatus {
    case .notDetermined:
      if !requestedAuthorization {
        requestedAuthorization = true
        manager.requestWhenInUseAuthorization()
      }
    case .authorizedAlways, .authorizedWhenInUse:
      startUpdates(manager)
    case .denied, .restricted:
      finish(error: "permission_denied")
    @unknown default:
      finish(error: "failed")
    }
  }

  private func startUpdates(_ manager: CLLocationManager) {
    guard !updating else {
      return
    }
    updating = true
    reducedAccuracy = manager.accuracyAuthorization == .reducedAccuracy
    // Times are measured from here, not from the probe call, so a permission prompt does not
    // count towards the time to first fix.
    updatesStart = ProbeClock.now()
    updatesStartDate = Date()
    manager.startUpdatingLocation()
    DispatchQueue.main.asyncAfter(deadline: .now() + max(durationMs, 0) / 1000) { [weak self] in
      self?.finish(error: nil)
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    for location in locations {
      // Negative accuracy marks an invalid fix; older timestamps are cached fixes from before
      // this probe started.
      guard location.horizontalAccuracy >= 0, location.timestamp >= updatesStartDate else {
        continue
      }
      if firstFixMs == nil {
        firstFixMs = ProbeClock.ms(since: updatesStart)
      }
      bestAccuracyM = min(bestAccuracyM ?? location.horizontalAccuracy, location.horizontalAccuracy)
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // kCLErrorLocationUnknown is temporary and the manager keeps trying.
    if let clError = error as? CLError, clError.code == .denied {
      finish(error: "permission_denied")
    }
  }

  private func finish(error: String?) {
    guard once.claim() else {
      return
    }
    if let manager {
      manager.stopUpdatingLocation()
      manager.delegate = nil
    }
    manager = nil
    var reportedError = error
    if reportedError == nil && reducedAccuracy {
      // The person allowed only approximate location, so accuracy is kilometres by design.
      reportedError = "reduced_accuracy"
    }
    completion([
      "feature": DeviceCapabilities.hasGnss(),
      "providerEnabled": providerEnabled,
      "satelliteDataAvailable": false,
      "firstFixMs": nullable(firstFixMs),
      "bestAccuracyM": nullable(bestAccuracyM),
      "samples": [Any](),
      "constellations": [String](),
      "error": nullable(reportedError),
    ])
    keepAlive = nil
  }
}
