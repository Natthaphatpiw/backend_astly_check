import AVFoundation
import ExpoModulesCore
import UIKit

/// The module's default native view (`requireNativeView('AstlyDiagnostics')`). Shows the lens
/// opened by `cameraOpen`; the camera attaches to the most recently created preview.
public final class AstlyCameraPreviewView: ExpoView, CameraPreviewSurface {
  private let previewLayer = AVCaptureVideoPreviewLayer()

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
    CameraPreviewRegistry.register(self)
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer.frame = bounds
  }

  func show(_ session: AVCaptureSession?) {
    if previewLayer.session !== session {
      previewLayer.session = session
    }
  }
}
