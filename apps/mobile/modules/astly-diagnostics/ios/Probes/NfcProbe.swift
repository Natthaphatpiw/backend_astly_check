import CoreNFC
import Foundation

/// NFC tag reader mode. iOS shows its own scanning sheet while the session runs, ends the
/// session by itself after about 60 seconds, and needs the NFC tag-reading entitlement.
final class NfcReader: NSObject, NFCTagReaderSessionDelegate {
  private static let felicaSystemCodesKey = "com.apple.developer.nfc.readersession.felica.systemcodes"
  /// How long to wait for the session to become active (or fail) before giving up.
  private static let startTimeout: TimeInterval = 5
  /// Pause before polling again after a tag, so one tap is not reported many times.
  private static let repollDelay: TimeInterval = 1

  /// Receives each tag as an `onNfcTag` event body. Set once, before the first start.
  var emit: ((ProbeResult) -> Void)?
  private let queue = DispatchQueue(label: "expo.modules.astlydiagnostics.nfc")

  // Touched only on `queue`, where the session delivers its delegate calls.
  private var session: NFCTagReaderSession?
  private var startedAt: TimeInterval = 0
  private var pendingStart: ((ProbeResult) -> Void)?

  override init() {
    super.init()
  }

  static func state() -> ProbeResult {
    let available = NFCTagReaderSession.readingAvailable
    return [
      "feature": available,
      // iOS has no NFC switch: the reader is usable whenever the hardware is there.
      "enabled": available ? true : NSNull(),
      "readerModeSupported": available,
    ]
  }

  func start(completion: @escaping (ProbeResult) -> Void) {
    queue.async {
      guard NFCTagReaderSession.readingAvailable else {
        completion(NfcReader.startResult(started: false, error: "unsupported"))
        return
      }
      if self.session != nil {
        if self.pendingStart != nil {
          completion(NfcReader.startResult(started: false, error: "busy"))
        } else {
          completion(NfcReader.startResult(started: true, error: nil))
        }
        return
      }
      var polling: NFCTagReaderSession.PollingOption = [.iso14443, .iso15693]
      // FeliCa polling fails the whole session unless Info.plist lists FeliCa system codes.
      if let codes = Bundle.main.object(forInfoDictionaryKey: NfcReader.felicaSystemCodesKey) as? [String], !codes.isEmpty {
        polling.insert(.iso18092)
      }
      guard let session = NFCTagReaderSession(pollingOption: polling, delegate: self, queue: self.queue) else {
        completion(NfcReader.startResult(started: false, error: "failed"))
        return
      }
      self.session = session
      self.startedAt = ProbeClock.now()
      self.pendingStart = completion
      // The session presents system UI; start it from the main thread like UI work.
      DispatchQueue.main.async {
        session.begin()
      }

      self.queue.asyncAfter(deadline: .now() + NfcReader.startTimeout) { [weak self] in
        guard let self, let pending = self.pendingStart, self.session === session else {
          return
        }
        self.pendingStart = nil
        self.session = nil
        session.invalidate()
        pending(NfcReader.startResult(started: false, error: "timeout"))
      }
    }
  }

  func stop(completion: @escaping () -> Void) {
    queue.async {
      if let session = self.session {
        self.session = nil
        session.invalidate()
      }
      if let pending = self.pendingStart {
        self.pendingStart = nil
        pending(NfcReader.startResult(started: false, error: "cancelled"))
      }
      completion()
    }
  }

  // MARK: - NFCTagReaderSessionDelegate

  func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {
    guard session === self.session, let pending = pendingStart else {
      return
    }
    pendingStart = nil
    pending(NfcReader.startResult(started: true, error: nil))
  }

  func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
    guard session === self.session else {
      return
    }
    self.session = nil
    if let pending = pendingStart {
      pendingStart = nil
      pending(NfcReader.startResult(started: false, error: NfcReader.errorCode(error)))
    }
  }

  func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
    let tMs = ProbeClock.ms(since: startedAt)
    for tag in tags {
      let description = NfcReader.describe(tag)
      emit?([
        "techList": description.techList,
        "idLength": description.idLength,
        "tMs": tMs,
      ])
    }
    // Reading a tag is not needed; keep the session open for the next tap.
    queue.asyncAfter(deadline: .now() + NfcReader.repollDelay) { [weak self] in
      guard let self, session === self.session, session.isReady else {
        return
      }
      session.restartPolling()
    }
  }

  // MARK: - Helpers

  private static func startResult(started: Bool, error: String?) -> ProbeResult {
    return ["started": started, "error": nullable(error)]
  }

  /// Technology names in Android's terms, from the tag type iOS reports.
  private static func describe(_ tag: NFCTag) -> (techList: [String], idLength: Int) {
    switch tag {
    case .miFare(let mifare):
      switch mifare.mifareFamily {
      case .ultralight:
        return (["NfcA", "MifareUltralight"], mifare.identifier.count)
      case .plus, .desfire:
        return (["NfcA", "IsoDep"], mifare.identifier.count)
      default:
        return (["NfcA"], mifare.identifier.count)
      }
    case .iso7816(let iso7816):
      // ISO 14443-A cards carry historical bytes, ISO 14443-B cards application data.
      var techList: [String] = []
      if iso7816.historicalBytes != nil {
        techList.append("NfcA")
      } else if iso7816.applicationData != nil {
        techList.append("NfcB")
      }
      techList.append("IsoDep")
      return (techList, iso7816.identifier.count)
    case .iso15693(let iso15693):
      return (["NfcV"], iso15693.identifier.count)
    case .feliCa(let felica):
      return (["NfcF"], felica.currentIDm.count)
    @unknown default:
      return ([], 0)
    }
  }

  /// NFCReaderError codes, compared by number (NFCError.h).
  private static func errorCode(_ error: Error) -> String {
    let nsError = error as NSError
    guard nsError.domain == NFCErrorDomain else {
      return "failed"
    }
    switch nsError.code {
    case 1:
      return "unsupported"
    case 2:
      // Security violation: the app is missing the NFC tag-reading entitlement.
      return "permission_denied"
    case 6:
      return "disabled"
    case 200:
      return "cancelled"
    case 201:
      return "timeout"
    case 203:
      return "busy"
    default:
      return "failed"
    }
  }
}
