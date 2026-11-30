import AVFoundation
import Foundation

/// Something that can show a capture session, implemented by AstlyCameraPreviewView.
@MainActor
protocol CameraPreviewSurface: AnyObject {
  func show(_ session: AVCaptureSession?)
}

/// The camera opened by `cameraOpen` is shown in the most recently created preview.
@MainActor
enum CameraPreviewRegistry {
  private static weak var surface: CameraPreviewSurface?
  private static weak var session: AVCaptureSession?

  /// Called by each new preview; it takes over the running session, if any.
  static func register(_ surface: CameraPreviewSurface) {
    self.surface = surface
    surface.show(session)
  }

  /// Shows `session` (or nothing, for nil) in the most recent preview. True when one exists.
  @discardableResult
  static func attach(_ session: AVCaptureSession?) -> Bool {
    self.session = session
    guard let surface else {
      return false
    }
    surface.show(session)
    return true
  }
}
