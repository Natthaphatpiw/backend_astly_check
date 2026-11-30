import AVFoundation
import UIKit

/// What UIKit reports about the built-in screen.
enum DisplayProbe {
  static func read(completion: @escaping (ProbeResult) -> Void) {
    DispatchQueue.main.async {
      completion(readOnMain())
    }
  }

  private static func readOnMain() -> ProbeResult {
    let screen = currentScreen()
    // nativeBounds is in pixels, portrait-up.
    let pixels = screen.nativeBounds.size
    let maxFps = Double(screen.maximumFramesPerSecond)

    return [
      "widthPx": Int(pixels.width.rounded()),
      "heightPx": Int(pixels.height.rounded()),
      // iOS gives apps the point scale, not the physical pixel density.
      "densityDpi": NSNull(),
      "xdpi": NSNull(),
      "ydpi": NSNull(),
      // The highest rate the panel runs at; ProMotion panels vary it below that on their own.
      "refreshRateHz": maxFps > 0 ? maxFps : NSNull(),
      "supportedRefreshRatesHz": maxFps > 0 ? [maxFps] : [Double](),
      "hdrTypes": hdrTypes(),
      "isWideColorGamut": screen.traitCollection.displayGamut == .P3,
      "brightness": Double(screen.brightness),
    ]
  }

  private static func currentScreen() -> UIScreen {
    for scene in UIApplication.shared.connectedScenes {
      if let windowScene = scene as? UIWindowScene {
        return windowScene.screen
      }
    }
    return UIScreen.main
  }

  /// HDR formats the device can show on its own display. `availableHDRModes` is deprecated from
  /// iOS 26 in favor of a single yes/no (`eligibleForHDRPlayback`) but still answers per format.
  private static func hdrTypes() -> [String] {
    let modes = AVPlayer.availableHDRModes
    var types: [String] = []
    if modes.contains(.hdr10) {
      types.append("hdr10")
    }
    if modes.contains(.hlg) {
      types.append("hlg")
    }
    if modes.contains(.dolbyVision) {
      types.append("dolby_vision")
    }
    return types
  }
}
