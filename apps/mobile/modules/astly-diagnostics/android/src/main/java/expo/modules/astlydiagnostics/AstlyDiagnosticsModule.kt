package expo.modules.astlydiagnostics

import android.content.Context
import expo.modules.astlydiagnostics.probes.HardwareFactsProbe
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The JavaScript-facing surface of the native probes. Keep this file to wiring: each probe
// lives in its own file under probes/ and returns raw measurements only.
class AstlyDiagnosticsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AstlyDiagnostics")

    AsyncFunction("getHardwareFacts") {
      HardwareFactsProbe.read(context)
    }
  }
}
