import AVFoundation
import CoreMedia
import CoreVideo
import Foundation

enum CameraPermission {
  /// Asks once when undetermined. The completion runs on an arbitrary queue.
  static func ensure(_ completion: @escaping (Bool) -> Void) {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      completion(true)
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { granted in
        completion(granted)
      }
    default:
      completion(false)
    }
  }
}

/// The cameras iOS exposes, one entry per physical lens. The TrueDepth and LiDAR cameras are
/// built on the front and back wide-angle lenses, so they show up as "depth_output" on those
/// entries instead of as extra cameras.
enum CameraInventory {
  struct Summary {
    let hasBack: Bool
    let hasFront: Bool
    let hasBackFlash: Bool
  }

  static func physicalDevices() -> [AVCaptureDevice] {
    return AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera],
      mediaType: .video,
      position: .unspecified
    ).devices
  }

  private static func depthDevices() -> [AVCaptureDevice] {
    return AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInTrueDepthCamera, .builtInLiDARDepthCamera],
      mediaType: .video,
      position: .unspecified
    ).devices
  }

  static func read() -> Summary {
    let devices = physicalDevices()
    let back = devices.filter { $0.position == .back }
    return Summary(
      hasBack: !back.isEmpty,
      hasFront: devices.contains { $0.position == .front },
      hasBackFlash: back.contains { $0.hasFlash || $0.hasTorch }
    )
  }

  static func list() -> [ProbeResult] {
    let depth = depthDevices()
    var entries: [ProbeResult] = []
    var depthPositionsUsed = Set<Int>()

    for device in physicalDevices() {
      var capabilities: [String] = []
      if device.isExposureModeSupported(.custom) && device.isLockingFocusWithCustomLensPositionSupported {
        capabilities.append("manual_sensor")
      }
      if device.deviceType == .builtInWideAngleCamera {
        for depthDevice in depth where depthDevice.position == device.position {
          if !capabilities.contains("depth_output") {
            capabilities.append("depth_output")
          }
          capabilities.append(depthDevice.deviceType == .builtInLiDARDepthCamera ? "lidar" : "truedepth")
          depthPositionsUsed.insert(device.position.rawValue)
        }
      }
      entries.append(describe(device, capabilities: capabilities))
    }
    // A depth camera whose lens is not listed on its own still gets an entry.
    for device in depth where !depthPositionsUsed.contains(device.position.rawValue) {
      let tag = device.deviceType == .builtInLiDARDepthCamera ? "lidar" : "truedepth"
      entries.append(describe(device, capabilities: ["depth_output", tag]))
    }
    return entries
  }

  private static func describe(_ device: AVCaptureDevice, capabilities: [String]) -> ProbeResult {
    let facing: String
    switch device.position {
    case .back:
      facing = "back"
    case .front:
      facing = "front"
    default:
      facing = "external"
    }

    // Largest still-photo size the lens offers, which is its sensor's pixel count.
    var pixelWidth: Int32 = 0
    var pixelHeight: Int32 = 0
    for format in device.formats {
      var sizes = format.supportedMaxPhotoDimensions
      sizes.append(CMVideoFormatDescriptionGetDimensions(format.formatDescription))
      for size in sizes where Int64(size.width) * Int64(size.height) > Int64(pixelWidth) * Int64(pixelHeight) {
        pixelWidth = size.width
        pixelHeight = size.height
      }
    }

    let focusSupported = device.isFocusModeSupported(.autoFocus) || device.isFocusModeSupported(.continuousAutoFocus)
    let minFocusDiopters: Any
    if !focusSupported {
      minFocusDiopters = 0.0
    } else if device.minimumFocusDistance > 0 {
      // minimumFocusDistance is in millimetres.
      minFocusDiopters = 1000.0 / Double(device.minimumFocusDistance)
    } else {
      minFocusDiopters = NSNull()
    }

    return [
      "id": device.uniqueID,
      "physicalId": NSNull(),
      "facing": facing,
      // iOS does not report focal length or sensor size per lens.
      "focalLengthsMm": [Double](),
      "apertures": device.lensAperture > 0 ? [Double(device.lensAperture)] : [Double](),
      "sensorWidthMm": NSNull(),
      "sensorHeightMm": NSNull(),
      "pixelWidth": pixelWidth > 0 ? Int(pixelWidth) as Any : NSNull(),
      "pixelHeight": pixelHeight > 0 ? Int(pixelHeight) as Any : NSNull(),
      "minFocusDistanceDiopters": minFocusDiopters,
      "hasFlash": device.hasFlash,
      // iOS has no per-lens stabilization flag; false means "not reported", not "absent".
      "hasOis": false,
      "hardwareLevel": NSNull(),
      "isLogicalMultiCamera": false,
      "capabilities": capabilities,
    ]
  }
}

/// One capture session at a time, shared by cameraOpen/cameraGrab/cameraClose and the torch test.
/// Session work runs on `sessionQueue`; frames arrive on `videoQueue`, where all frame state lives.
final class CameraController: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  let sessionQueue = DispatchQueue(label: "expo.modules.astlydiagnostics.camera.session")
  let videoQueue = DispatchQueue(label: "expo.modules.astlydiagnostics.camera.video")

  // Touched only on `sessionQueue`.
  private(set) var session: AVCaptureSession?
  private(set) var device: AVCaptureDevice?
  /// What the running session is for: `.preview` (cameraOpen) or `.torch` (runTorchCapture).
  private(set) var owner: Owner?

  enum Owner {
    case preview
    case torch
  }

  // Touched only on `videoQueue`.
  private var firstFrameWaiter: ((Int, Int) -> Void)?
  /// Receives every frame while set, with the time it arrived.
  var frameHandler: ((CVPixelBuffer, TimeInterval) -> Void)?

  // MARK: - Session

  /// Starts a session for `device`. With width and height, picks the smallest 420f format that
  /// covers them; otherwise uses `preset`. Session queue only.
  func startSession(device: AVCaptureDevice, owner: Owner, width: Int?, height: Int?, preset: AVCaptureSession.Preset?) throws {
    stopSession()
    let session = AVCaptureSession()
    session.beginConfiguration()
    let input = try AVCaptureDeviceInput(device: device)
    guard session.canAddInput(input) else {
      session.commitConfiguration()
      throw CameraError.configuration
    }
    session.addInput(input)

    let output = AVCaptureVideoDataOutput()
    let fullRange = kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    let videoRange = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    let pixelFormat = output.availableVideoPixelFormatTypes.contains(fullRange) ? fullRange : videoRange
    output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: pixelFormat]
    output.alwaysDiscardsLateVideoFrames = true
    output.setSampleBufferDelegate(self, queue: videoQueue)
    guard session.canAddOutput(output) else {
      session.commitConfiguration()
      throw CameraError.configuration
    }
    session.addOutput(output)

    if let width, let height, let format = CameraController.bestFormat(device, width: width, height: height) {
      // Setting the active format switches the session to the inputPriority preset.
      try device.lockForConfiguration()
      device.activeFormat = format
      device.unlockForConfiguration()
    } else if let preset, session.canSetSessionPreset(preset) {
      session.sessionPreset = preset
    }

    try device.lockForConfiguration()
    if device.isFocusModeSupported(.continuousAutoFocus) {
      device.focusMode = .continuousAutoFocus
    }
    if device.isExposureModeSupported(.continuousAutoExposure) {
      device.exposureMode = .continuousAutoExposure
    }
    device.unlockForConfiguration()

    session.commitConfiguration()
    session.startRunning()
    self.session = session
    self.device = device
    self.owner = owner
  }

  /// Session queue only.
  func stopSession() {
    guard let session else {
      return
    }
    if let device, device.hasTorch, (try? device.lockForConfiguration()) != nil {
      if device.isTorchModeSupported(.off) {
        device.torchMode = .off
      }
      device.unlockForConfiguration()
    }
    session.stopRunning()
    for output in session.outputs {
      (output as? AVCaptureVideoDataOutput)?.setSampleBufferDelegate(nil, queue: nil)
      session.removeOutput(output)
    }
    for input in session.inputs {
      session.removeInput(input)
    }
    self.session = nil
    self.device = nil
    self.owner = nil
    videoQueue.async {
      self.firstFrameWaiter = nil
      self.frameHandler = nil
    }
  }

  /// Calls back with the size of the first frame, or nil after `timeout`. Session queue.
  func awaitFirstFrame(timeout: TimeInterval, completion: @escaping ((width: Int, height: Int)?) -> Void) {
    let once = Once()
    videoQueue.async {
      self.firstFrameWaiter = { width, height in
        if once.claim() {
          completion((width, height))
        }
      }
    }
    videoQueue.asyncAfter(deadline: .now() + timeout) {
      if once.claim() {
        self.firstFrameWaiter = nil
        completion(nil)
      }
    }
  }

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else {
      return
    }
    let now = ProbeClock.now()
    if let waiter = firstFrameWaiter {
      firstFrameWaiter = nil
      waiter(CVPixelBufferGetWidth(pixelBuffer), CVPixelBufferGetHeight(pixelBuffer))
    }
    frameHandler?(pixelBuffer, now)
  }

  /// The smallest full-range 4:2:0 format at least as large as the request in both directions,
  /// preferring formats that reach 30 fps.
  private static func bestFormat(_ device: AVCaptureDevice, width: Int, height: Int) -> AVCaptureDevice.Format? {
    let wantLong = max(width, height)
    let wantShort = min(width, height)
    var best: AVCaptureDevice.Format?
    var bestScore = (fps: false, area: Int.max)
    for format in device.formats {
      guard CMFormatDescriptionGetMediaSubType(format.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange else {
        continue
      }
      let dimensions = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
      let long = Int(max(dimensions.width, dimensions.height))
      let short = Int(min(dimensions.width, dimensions.height))
      guard long >= wantLong, short >= wantShort else {
        continue
      }
      let reaches30 = format.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 30 }
      let area = long * short
      if best == nil || (reaches30 && !bestScore.fps) || (reaches30 == bestScore.fps && area < bestScore.area) {
        best = format
        bestScore = (reaches30, area)
      }
    }
    return best
  }

  enum CameraError: Error {
    case configuration
  }
}

// MARK: - cameraOpen / cameraGrab / cameraClose

extension CameraController {
  func open(id: String, width: Int, height: Int, completion: @escaping (ProbeResult) -> Void) {
    func result(ok: Bool, attached: Bool, size: (width: Int, height: Int)?, error: String?) -> ProbeResult {
      return [
        "ok": ok,
        "previewAttached": attached,
        "width": nullable(size?.width),
        "height": nullable(size?.height),
        "error": nullable(error),
      ]
    }

    CameraPermission.ensure { granted in
      guard granted else {
        completion(result(ok: false, attached: false, size: nil, error: "permission_denied"))
        return
      }
      self.sessionQueue.async {
        guard self.owner != .torch else {
          completion(result(ok: false, attached: false, size: nil, error: "busy"))
          return
        }
        guard let device = AVCaptureDevice(uniqueID: id) else {
          completion(result(ok: false, attached: false, size: nil, error: "not_found"))
          return
        }
        do {
          try self.startSession(device: device, owner: .preview, width: max(width, 1), height: max(height, 1), preset: .high)
        } catch {
          self.stopSession()
          completion(result(ok: false, attached: false, size: nil, error: "failed"))
          return
        }
        let session = self.session
        self.awaitFirstFrame(timeout: 4) { size in
          DispatchQueue.main.async {
            let attached = CameraPreviewRegistry.attach(session)
            completion(result(ok: size != nil, attached: attached, size: size, error: size == nil ? "timeout" : nil))
          }
        }
      }
    }
  }

  func close(completion: @escaping () -> Void) {
    sessionQueue.async {
      if self.owner == .preview {
        self.stopSession()
      }
      DispatchQueue.main.async {
        CameraPreviewRegistry.attach(nil)
        completion()
      }
    }
  }

  func grab(count: Int, intervalMs: Double, focusDiopters: Double?, downscale: Int, completion: @escaping (ProbeResult) -> Void) {
    sessionQueue.async {
      guard self.owner == .preview, let device = self.device, let session = self.session, session.isRunning else {
        completion(["frames": [Any](), "error": self.owner == .torch ? "busy" : "not_open"])
        return
      }
      let wanted = max(count, 0)
      guard wanted > 0 else {
        completion(["frames": [Any](), "error": NSNull()])
        return
      }
      let focusChanged = CameraController.applyFocus(device, diopters: focusDiopters)
      let start = ProbeClock.now()
      // After a focus change the lens needs a moment to get there.
      let firstFrameAt = start + (focusChanged ? 0.3 : 0)
      let interval = max(intervalMs, 0) / 1000
      let factor = max(downscale, 1)
      let once = Once()
      var frames: [ProbeResult] = []
      var lastKept: TimeInterval?

      let finish: (String?) -> Void = { error in
        // Video queue.
        guard once.claim() else {
          return
        }
        self.frameHandler = nil
        completion(["frames": frames, "error": nullable(error)])
      }

      self.videoQueue.async {
        self.frameHandler = { pixelBuffer, now in
          guard now >= firstFrameAt else {
            return
          }
          if let lastKept, now - lastKept < interval {
            return
          }
          guard let luma = LumaFrame.downscale(pixelBuffer, factor: factor) else {
            return
          }
          lastKept = now
          frames.append([
            "tMs": ProbeClock.ms(from: start, to: now),
            "width": luma.width,
            "height": luma.height,
            "luma": luma.data,
            "exposureNs": CameraController.exposureNs(device),
            "iso": Double(device.iso),
            // iOS reports a unitless lens position, not a focus distance.
            "focusDiopters": NSNull(),
            "afState": CameraController.afState(device),
          ])
          if frames.count >= wanted {
            finish(nil)
          }
        }
      }
      let timeout = Double(wanted) * interval + (focusChanged ? 0.3 : 0) + 3
      self.videoQueue.asyncAfter(deadline: .now() + timeout) {
        finish("timeout")
      }
    }
  }

  /// Nil keeps or restores continuous autofocus. A number locks the lens at an approximate
  /// position: iOS lens positions run from 0 (closest) to 1 (farthest), and the diopter scale is
  /// mapped linearly onto that range using the lens's closest focus distance.
  /// Returns true when the focus setting changed. Session queue.
  static func applyFocus(_ device: AVCaptureDevice, diopters: Double?) -> Bool {
    guard (try? device.lockForConfiguration()) != nil else {
      return false
    }
    defer { device.unlockForConfiguration() }
    guard let diopters else {
      if device.focusMode != .continuousAutoFocus && device.isFocusModeSupported(.continuousAutoFocus) {
        device.focusMode = .continuousAutoFocus
        return true
      }
      return false
    }
    guard device.isLockingFocusWithCustomLensPositionSupported else {
      return false
    }
    let closest = device.minimumFocusDistance > 0 ? 1000.0 / Double(device.minimumFocusDistance) : 10.0
    let position = Float(min(max(1 - diopters / closest, 0), 1))
    device.setFocusModeLocked(lensPosition: position, completionHandler: nil)
    return true
  }

  static func exposureNs(_ device: AVCaptureDevice) -> Any {
    let seconds = CMTimeGetSeconds(device.exposureDuration)
    return seconds.isFinite && seconds > 0 ? seconds * 1_000_000_000 : NSNull()
  }

  /// Android-style autofocus state names: "inactive" while the lens is held at a fixed position
  /// (or has no autofocus), otherwise whether continuous autofocus is moving the lens.
  static func afState(_ device: AVCaptureDevice) -> String {
    if device.focusMode == .locked {
      return "inactive"
    }
    return device.isAdjustingFocus ? "passive_scan" : "passive_focused"
  }
}

/// 8-bit luma from the Y plane of a 4:2:0 pixel buffer.
enum LumaFrame {
  /// Box-averages `factor` × `factor` blocks. Row-major, width × height bytes.
  static func downscale(_ pixelBuffer: CVPixelBuffer, factor: Int) -> (width: Int, height: Int, data: Data)? {
    CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
    guard
      CVPixelBufferIsPlanar(pixelBuffer),
      CVPixelBufferGetPlaneCount(pixelBuffer) >= 1,
      let base = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0)
    else {
      return nil
    }
    let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
    let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
    let outWidth = width / factor
    let outHeight = height / factor
    guard outWidth > 0, outHeight > 0 else {
      return nil
    }
    let source = base.assumingMemoryBound(to: UInt8.self)
    var data = Data(count: outWidth * outHeight)
    data.withUnsafeMutableBytes { raw in
      guard let target = raw.baseAddress?.assumingMemoryBound(to: UInt8.self) else {
        return
      }
      if factor == 1 {
        for y in 0..<outHeight {
          memcpy(target + y * outWidth, source + y * stride, outWidth)
        }
        return
      }
      let area = factor * factor
      for y in 0..<outHeight {
        let rowStart = source + y * factor * stride
        for x in 0..<outWidth {
          var sum = 0
          var block = rowStart + x * factor
          for _ in 0..<factor {
            for dx in 0..<factor {
              sum += Int(block[dx])
            }
            block += stride
          }
          target[y * outWidth + x] = UInt8(sum / area)
        }
      }
    }
    return (outWidth, outHeight, data)
  }

  /// Mean of the Y plane, 0-255.
  static func mean(_ pixelBuffer: CVPixelBuffer) -> Double? {
    CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
    guard
      CVPixelBufferIsPlanar(pixelBuffer),
      CVPixelBufferGetPlaneCount(pixelBuffer) >= 1,
      let base = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0)
    else {
      return nil
    }
    let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
    let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
    guard width > 0, height > 0 else {
      return nil
    }
    let source = base.assumingMemoryBound(to: UInt8.self)
    var total = 0
    for y in 0..<height {
      let row = source + y * stride
      var rowSum = 0
      for x in 0..<width {
        rowSum += Int(row[x])
      }
      total += rowSum
    }
    return Double(total) / Double(width * height)
  }
}
