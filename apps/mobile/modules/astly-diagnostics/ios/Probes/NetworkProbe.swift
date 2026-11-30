import CoreTelephony
import Foundation
import Network

/// Network state from NWPathMonitor. iOS exposes no Wi-Fi RSSI, link speed, frequency, SIM
/// state or cellular signal strength to apps, so those are null or "unknown".
enum NetworkProbe {
  static func state(completion: @escaping (ProbeResult) -> Void) {
    ProbeQueues.general.async {
      completion(readState())
    }
  }

  private static func readState() -> ProbeResult {
    let general = firstPath(NWPathMonitor())
    let wifiPath = firstPath(NWPathMonitor(requiredInterfaceType: .wifi))
    let cellularPath = firstPath(NWPathMonitor(requiredInterfaceType: .cellular))

    let activeTransport: String
    if let path = general, path.status == .satisfied {
      if path.usesInterfaceType(.wifi) {
        activeTransport = "wifi"
      } else if path.usesInterfaceType(.cellular) {
        activeTransport = "cellular"
      } else if path.usesInterfaceType(.wiredEthernet) {
        activeTransport = "ethernet"
      } else {
        activeTransport = "other"
      }
    } else {
      activeTransport = "none"
    }

    let wifiUsable = wifiPath?.status == .satisfied
    let wifiConnected = wifiUsable || (general?.availableInterfaces.contains { $0.type == .wifi } ?? false)

    // A radio access technology is reported only while a SIM is registered on a network.
    let info = CTTelephonyNetworkInfo()
    let registered = (info.serviceCurrentRadioAccessTechnology ?? [:]).values.contains { !$0.isEmpty }

    return [
      "activeTransport": activeTransport,
      "wifi": [
        "feature": true,
        "enabled": NSNull(),
        "connected": wifiConnected,
        // iOS has no "validated" flag; a satisfied Wi-Fi-only path is the closest it reports.
        "validated": wifiUsable,
        "rssiDbm": NSNull(),
        "linkSpeedMbps": NSNull(),
        "frequencyMhz": NSNull(),
      ] as ProbeResult,
      "cellular": [
        "feature": DeviceCapabilities.hasCellularRadio(),
        "simState": registered ? "ready" : "unknown",
        "activeSimCount": NSNull(),
        "signalLevel": NSNull(),
        "signalDbm": NSNull(),
        "dataNetworkAvailable": cellularPath?.status == .satisfied,
        "operatorPresent": registered,
      ] as ProbeResult,
    ]
  }

  /// Starts the monitor, waits for its first path, then cancels it.
  private static func firstPath(_ monitor: NWPathMonitor, timeout: TimeInterval = 2) -> NWPath? {
    let semaphore = DispatchSemaphore(value: 0)
    let path = Locked<NWPath?>(nil)
    monitor.pathUpdateHandler = { update in
      path.set(update)
      semaphore.signal()
    }
    monitor.start(queue: DispatchQueue(label: "expo.modules.astlydiagnostics.path"))
    _ = semaphore.wait(timeout: .now() + timeout)
    monitor.cancel()
    return path.get()
  }

  static func scanWifiResult() -> ProbeResult {
    // iOS does not let apps scan for Wi-Fi networks.
    return [
      "accessPointCount": NSNull(),
      "strongestRssiDbm": NSNull(),
      "error": "unsupported",
    ]
  }
}

/// An HTTP GET over a connection pinned to one interface type with Network.framework.
/// URLSession cannot be forced onto cellular while Wi-Fi is up; NWParameters can.
final class TransportPing {
  private let transport: String
  private let urlString: String
  private let timeoutMs: Double
  private let completion: (ProbeResult) -> Void
  private let queue = DispatchQueue(label: "expo.modules.astlydiagnostics.ping")
  private let once = Once()

  private var connection: NWConnection?
  private var reachedReady = false
  private var sentAt: TimeInterval = 0
  private var received = Data()
  private var keepAlive: TransportPing?

  init(transport: String, url: String, timeoutMs: Double, completion: @escaping (ProbeResult) -> Void) {
    self.transport = transport == "cellular" ? "cellular" : "wifi"
    self.urlString = url
    self.timeoutMs = timeoutMs
    self.completion = completion
  }

  func start() {
    keepAlive = self
    queue.async {
      self.begin()
    }
  }

  private func begin() {
    guard
      let url = URL(string: urlString),
      let scheme = url.scheme?.lowercased(),
      scheme == "https" || scheme == "http",
      let host = url.host, !host.isEmpty
    else {
      finish(status: nil, latencyMs: nil, error: "failed")
      return
    }
    let useTls = scheme == "https"
    let portNumber = url.port ?? (useTls ? 443 : 80)
    guard portNumber > 0, portNumber <= Int(UInt16.max), let port = NWEndpoint.Port(rawValue: UInt16(portNumber)) else {
      finish(status: nil, latencyMs: nil, error: "failed")
      return
    }

    let parameters = NWParameters(tls: useTls ? NWProtocolTLS.Options() : nil, tcp: NWProtocolTCP.Options())
    parameters.requiredInterfaceType = transport == "cellular" ? .cellular : .wifi

    // The request line needs the path as it was written, still percent-encoded.
    let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
    let encodedPath = components?.percentEncodedPath ?? ""
    var path = encodedPath.isEmpty ? "/" : encodedPath
    if let query = components?.percentEncodedQuery, !query.isEmpty {
      path += "?" + query
    }
    let defaultPort = useTls ? 443 : 80
    let hostHeader = url.port == nil || portNumber == defaultPort ? host : "\(host):\(portNumber)"
    let request = "GET \(path) HTTP/1.1\r\nHost: \(hostHeader)\r\nUser-Agent: AstlyCheck\r\nAccept: */*\r\nConnection: close\r\n\r\n"

    let connection = NWConnection(host: NWEndpoint.Host(host), port: port, using: parameters)
    self.connection = connection
    connection.stateUpdateHandler = { [weak self] state in
      self?.handle(state, request: request)
    }
    connection.start(queue: queue)

    let timeout = max(timeoutMs, 0) / 1000
    queue.asyncAfter(deadline: .now() + timeout) { [weak self] in
      self?.finish(status: nil, latencyMs: nil, error: "timeout")
    }
  }

  private func handle(_ state: NWConnection.State, request: String) {
    switch state {
    case .ready:
      guard !reachedReady else {
        return
      }
      reachedReady = true
      sentAt = ProbeClock.now()
      connection?.send(content: Data(request.utf8), completion: .contentProcessed { [weak self] error in
        if error != nil {
          self?.finish(status: nil, latencyMs: nil, error: "failed")
        }
      })
      receive()
    case .waiting:
      // No usable network of that type, or the connection attempt failed and would only be
      // retried when the path changes.
      let satisfied = connection?.currentPath?.status == .satisfied
      finish(status: nil, latencyMs: nil, error: satisfied ? "failed" : "no_network")
    case .failed:
      finish(status: nil, latencyMs: nil, error: "failed")
    default:
      break
    }
  }

  private func receive() {
    connection?.receive(minimumIncompleteLength: 1, maximumLength: 16 * 1024) { [weak self] data, _, isComplete, error in
      guard let self else {
        return
      }
      if let data {
        self.received.append(data)
      }
      if let lineEnd = self.received.range(of: Data("\r\n".utf8)) {
        let latencyMs = ProbeClock.ms(since: self.sentAt)
        let statusLine = String(decoding: self.received[self.received.startIndex..<lineEnd.lowerBound], as: UTF8.self)
        let parts = statusLine.split(separator: " ")
        let status = parts.count >= 2 && parts[0].hasPrefix("HTTP/") ? Int(parts[1]) : nil
        self.finish(status: status, latencyMs: status == nil ? nil : latencyMs, error: status == nil ? "failed" : nil)
        return
      }
      if error != nil || isComplete || self.received.count > 64 * 1024 {
        self.finish(status: nil, latencyMs: nil, error: "failed")
        return
      }
      self.receive()
    }
  }

  private func finish(status: Int?, latencyMs: Double?, error: String?) {
    guard once.claim() else {
      return
    }
    connection?.stateUpdateHandler = nil
    connection?.cancel()
    connection = nil

    var ok = false
    if let status {
      ok = status >= 200 && status < 400
    }
    completion([
      "transport": transport,
      "networkAvailable": reachedReady,
      "ok": ok,
      "httpStatus": nullable(status),
      "latencyMs": nullable(latencyMs),
      "error": nullable(error),
    ])
    keepAlive = nil
  }
}
