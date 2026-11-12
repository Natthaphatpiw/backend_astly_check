import ExpoModulesCore

// The JavaScript-facing surface of the native probes. Keep this file to wiring: each probe
// lives in its own file under Probes/ and returns raw measurements only.
public class AstlyDiagnosticsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AstlyDiagnostics")

    AsyncFunction("getHardwareFacts") {
      return HardwareFactsProbe.read()
    }
  }
}
