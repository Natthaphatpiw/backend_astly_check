package expo.modules.astlydiagnostics

import android.content.Context
import android.view.KeyEvent
import expo.modules.astlydiagnostics.probes.ButtonMonitor
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

/**
 * Found by Expo autolinking (a *Package.kt file implementing Package). It lets the button probe
 * see volume key presses, which React Native does not expose. Keys are observed, never consumed,
 * so the volume still changes as usual.
 */
class AstlyDiagnosticsPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context): List<ReactActivityHandler> =
    listOf(
      object : ReactActivityHandler {
        override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
          ButtonMonitor.onKeyDown(keyCode, event)
          return false
        }
      }
    )
}
