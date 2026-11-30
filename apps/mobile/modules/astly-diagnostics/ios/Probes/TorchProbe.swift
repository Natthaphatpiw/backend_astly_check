import AVFoundation
import CoreMedia
import Foundation

/// Locks the exposure of the back wide camera, switches the torch through the given phases and
/// records the mean luma of each frame. Meant for a phone lying face down on a table.
extension CameraController {
  /// Frames dropped after each torch switch while the LED ramps up or down.
  private static let framesAfterSwitch = 8
  /// Auto-exposure gets at least this long to settle before it is locked, and at most `maxSettle`.
  private static let minSettle: TimeInterval = 1.0
  private static let maxSettle: TimeInterval = 3.0

  func runTorch(framesPerPhase: Int, phases: [String], completion: @escaping (ProbeResult) -> Void) {
    let start = ProbeClock.now()

    func result(device: AVCaptureDevice?, flash: Bool, locked: Bool, frames: [ProbeResult], error: String?) -> ProbeResult {
      return [
        "cameraId": nullable(device?.uniqueID),
        "flashAvailable": flash,
        "exposureLocked": locked,
        "frames": frames,
        "error": nullable(error),
      ]
    }

    CameraPermission.ensure { granted in
      guard granted else {
        completion(result(device: nil, flash: false, locked: false, frames: [], error: "permission_denied"))
        return
      }
      self.sessionQueue.async {
        guard self.session == nil else {
          completion(result(device: nil, flash: false, locked: false, frames: [], error: "busy"))
          return
        }
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else {
          completion(result(device: nil, flash: false, locked: false, frames: [], error: "unsupported"))
          return
        }
        let flash = device.hasTorch && device.isTorchModeSupported(.on)
        guard flash else {
          completion(result(device: device, flash: false, locked: false, frames: [], error: "unsupported"))
          return
        }
        do {
          try self.startSession(device: device, owner: .torch, width: nil, height: nil, preset: .vga640x480)
        } catch {
          self.stopSession()
          completion(result(device: device, flash: flash, locked: false, frames: [], error: "failed"))
          return
        }

        let perPhase = max(framesPerPhase, 0)
        let once = Once()
        var frames: [ProbeResult] = []
        var exposureLocked = false
        var settleStart: TimeInterval?
        var phaseIndex = -1
        var framesToSkip = 0
        var keptInPhase = 0

        let finish: (String?) -> Void = { error in
          // Video queue.
          guard once.claim() else {
            return
          }
          self.frameHandler = nil
          CameraController.setTorch(device, on: false)
          CameraController.unlockExposure(device)
          let kept = frames
          let locked = exposureLocked
          self.sessionQueue.async {
            if self.owner == .torch {
              self.stopSession()
            }
            completion(result(device: device, flash: flash, locked: locked, frames: kept, error: error))
          }
        }

        func beginPhase(_ index: Int) {
          phaseIndex = index
          keptInPhase = 0
          framesToSkip = CameraController.framesAfterSwitch
          if !CameraController.setTorch(device, on: phases[index] == "on") {
            finish("failed")
          }
        }

        self.videoQueue.async {
          self.frameHandler = { pixelBuffer, now in
            if phaseIndex < 0 {
              // Let auto-exposure settle with the torch off, then lock it.
              let settleFrom = settleStart ?? now
              settleStart = settleFrom
              let waited = now - settleFrom
              guard waited >= CameraController.maxSettle || (waited >= CameraController.minSettle && !device.isAdjustingExposure) else {
                return
              }
              exposureLocked = CameraController.lockExposure(device)
              if phases.isEmpty || perPhase == 0 {
                finish(exposureLocked ? nil : "exposure_not_locked")
                return
              }
              beginPhase(0)
              return
            }
            if framesToSkip > 0 {
              framesToSkip -= 1
              return
            }
            guard let meanLuma = LumaFrame.mean(pixelBuffer) else {
              return
            }
            frames.append([
              "tMs": ProbeClock.ms(from: start, to: now),
              "torch": phases[phaseIndex] == "on",
              "meanLuma": meanLuma,
              "exposureNs": CameraController.exposureNs(device),
              "iso": Double(device.iso),
            ])
            keptInPhase += 1
            if keptInPhase >= perPhase {
              if phaseIndex + 1 < phases.count {
                beginPhase(phaseIndex + 1)
              } else {
                finish(exposureLocked ? nil : "exposure_not_locked")
              }
            }
          }
        }

        // Generous: 15 fps worst case, plus settling.
        let expectedFrames = Double(phases.count * (perPhase + CameraController.framesAfterSwitch))
        let timeout = CameraController.maxSettle + expectedFrames / 15 + 3
        self.videoQueue.asyncAfter(deadline: .now() + timeout) {
          finish("timeout")
        }
      }
    }
  }

  @discardableResult
  static func setTorch(_ device: AVCaptureDevice, on: Bool) -> Bool {
    let mode: AVCaptureDevice.TorchMode = on ? .on : .off
    guard device.hasTorch, device.isTorchModeSupported(mode), (try? device.lockForConfiguration()) != nil else {
      return false
    }
    device.torchMode = mode
    device.unlockForConfiguration()
    return true
  }

  /// Locks exposure (and white balance) at the current values.
  static func lockExposure(_ device: AVCaptureDevice) -> Bool {
    guard (try? device.lockForConfiguration()) != nil else {
      return false
    }
    defer { device.unlockForConfiguration() }
    if device.isWhiteBalanceModeSupported(.locked) {
      device.whiteBalanceMode = .locked
    }
    if device.isExposureModeSupported(.locked) {
      device.exposureMode = .locked
      return true
    }
    if device.isExposureModeSupported(.custom) {
      device.setExposureModeCustom(
        duration: AVCaptureDevice.currentExposureDuration,
        iso: AVCaptureDevice.currentISO,
        completionHandler: nil
      )
      return true
    }
    return false
  }

  static func unlockExposure(_ device: AVCaptureDevice) {
    guard (try? device.lockForConfiguration()) != nil else {
      return
    }
    if device.isExposureModeSupported(.continuousAutoExposure) {
      device.exposureMode = .continuousAutoExposure
    }
    if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
      device.whiteBalanceMode = .continuousAutoWhiteBalance
    }
    device.unlockForConfiguration()
  }
}
