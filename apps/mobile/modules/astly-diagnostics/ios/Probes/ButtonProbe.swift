import AVFoundation
import Foundation
import UIKit

/// iOS has no key events for the volume and side buttons. Volume presses show up as changes of
/// the output volume, which iOS reports only while the audio session is active and only when
/// the volume actually moves (not at either end of the range). The lock state shows up as
/// protected data becoming unavailable, which happens only when a passcode is set.
final class ButtonMonitor {
  /// Receives each event as an `onButtonEvent` body. Set once, before the first start.
  var emit: ((ProbeResult) -> Void)?
  private let events = Locked([ProbeResult]())

  // Touched only on the main thread.
  private var running = false
  private var startedAt: TimeInterval = 0
  private var lastVolume: Float?
  private var volumeObservation: NSKeyValueObservation?
  private var observers: [NSObjectProtocol] = []
  private var savedSession: AudioSessionCoordinator.Saved?

  func start(completion: @escaping () -> Void) {
    DispatchQueue.main.async {
      guard !self.running else {
        completion()
        return
      }
      self.running = true
      self.startedAt = ProbeClock.now()
      self.events.set([])

      // Audio probes save and restore the session around their own work and keep it active
      // while this flag is set.
      AudioSessionCoordinator.keepActive.set(true)
      ProbeQueues.audio.async {
        let session = AVAudioSession.sharedInstance()
        let saved = AudioSessionCoordinator.save()
        // An ambient session mixes with other audio and needs no permission.
        try? session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
        try? session.setActive(true)
        let volume = session.outputVolume
        DispatchQueue.main.async {
          guard self.running else {
            // Stopped before the session was ready.
            ProbeQueues.audio.async {
              AudioSessionCoordinator.restore(saved)
            }
            completion()
            return
          }
          self.savedSession = saved
          self.observeVolume(session, initial: volume)
          completion()
        }
      }

      let center = NotificationCenter.default
      self.observers.append(center.addObserver(
        forName: UIApplication.protectedDataWillBecomeUnavailableNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        self?.record(type: "screen_off", volume: nil)
      })
      self.observers.append(center.addObserver(
        forName: UIApplication.protectedDataDidBecomeAvailableNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        self?.record(type: "screen_on", volume: nil)
      })
    }
  }

  func stop(completion: @escaping () -> Void) {
    DispatchQueue.main.async {
      guard self.running else {
        completion()
        return
      }
      self.running = false
      self.volumeObservation?.invalidate()
      self.volumeObservation = nil
      for observer in self.observers {
        NotificationCenter.default.removeObserver(observer)
      }
      self.observers.removeAll()
      let saved = self.savedSession
      self.savedSession = nil
      AudioSessionCoordinator.keepActive.set(false)
      ProbeQueues.audio.async {
        if let saved {
          AudioSessionCoordinator.restore(saved)
        }
        completion()
      }
    }
  }

  func recordedEvents() -> [ProbeResult] {
    return events.get()
  }

  /// Main thread.
  private func observeVolume(_ session: AVAudioSession, initial: Float) {
    guard running else {
      return
    }
    lastVolume = initial
    volumeObservation = session.observe(\.outputVolume, options: [.new]) { [weak self] _, change in
      guard let volume = change.newValue else {
        return
      }
      DispatchQueue.main.async {
        self?.volumeChanged(to: volume)
      }
    }
  }

  /// Main thread.
  private func volumeChanged(to volume: Float) {
    guard running else {
      return
    }
    if let previous = lastVolume {
      if volume > previous {
        record(type: "volume_up", volume: Double(volume))
      } else if volume < previous {
        record(type: "volume_down", volume: Double(volume))
      }
    }
    lastVolume = volume
    record(type: "volume_changed", volume: Double(volume))
  }

  /// Main thread.
  private func record(type: String, volume: Double?) {
    guard running else {
      return
    }
    let event: ProbeResult = [
      "type": type,
      "tMs": ProbeClock.ms(since: startedAt),
      "keyCode": NSNull(),
      "volume": nullable(volume),
    ]
    events.update { $0.append(event) }
    emit?(event)
  }
}
