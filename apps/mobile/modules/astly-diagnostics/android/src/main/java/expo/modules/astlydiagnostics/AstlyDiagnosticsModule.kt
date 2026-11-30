package expo.modules.astlydiagnostics

import android.content.Context
import expo.modules.astlydiagnostics.probes.AudioProbe
import expo.modules.astlydiagnostics.probes.ButtonMonitor
import expo.modules.astlydiagnostics.probes.CameraProbe
import expo.modules.astlydiagnostics.probes.DeviceInfoProbe
import expo.modules.astlydiagnostics.probes.IntegrityProbe
import expo.modules.astlydiagnostics.probes.PerformanceProbe
import expo.modules.astlydiagnostics.probes.RadioProbes
import expo.modules.astlydiagnostics.probes.SensorProbe
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// The JavaScript-facing surface of the native probes. Keep this file to wiring: each probe
// lives in its own file under probes/ and returns raw measurements only. Names and argument
// order match src/AstlyDiagnosticsModule.ts.
//
// Plain AsyncFunction bodies run on one shared module thread, so anything that waits or
// blocks is a Coroutine that moves its work to Dispatchers.IO or Default.
class AstlyDiagnosticsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AstlyDiagnostics")

    Events("onSensorData", "onButtonEvent", "onNfcTag")

    // Phase 0: static facts and workloads -------------------------------------------------
    AsyncFunction("getDeviceInfo") { DeviceInfoProbe.deviceInfo(context) }
    AsyncFunction("getDisplayInfo") { DeviceInfoProbe.displayInfo(context) }
    AsyncFunction("getBatteryInfo") { DeviceInfoProbe.batteryInfo(context) }

    AsyncFunction("runCpuBenchmark") Coroutine { options: CpuBenchmarkOptions ->
      withContext(Dispatchers.Default) { PerformanceProbe.cpuBenchmark(options.rounds, options.seed, options.threads) }
    }
    AsyncFunction("runMemoryTest") Coroutine { options: ByteCountOptions ->
      withContext(Dispatchers.Default) { PerformanceProbe.memoryTest(options.bytes) }
    }
    AsyncFunction("runStorageTest") Coroutine { options: ByteCountOptions ->
      withContext(Dispatchers.IO) { PerformanceProbe.storageTest(context, options.bytes) }
    }

    // Phase 0: radios ---------------------------------------------------------------------
    AsyncFunction("getNetworkState") { RadioProbes.networkState(context) }
    AsyncFunction("pingOverTransport") Coroutine { options: PingOptions ->
      RadioProbes.ping(context, options.transport, options.url, options.timeoutMs)
    }
    AsyncFunction("scanWifi") Coroutine { options: TimeoutOptions -> RadioProbes.wifiScan(context, options.timeoutMs) }
    AsyncFunction("scanBluetooth") Coroutine { options: DurationOptions ->
      RadioProbes.bluetoothScan(context, options.durationMs)
    }
    AsyncFunction("sampleGnss") Coroutine { options: DurationOptions -> RadioProbes.gnss(context, options.durationMs) }
    AsyncFunction("getNfcState") { RadioProbes.nfcState(context) }
    AsyncFunction("startNfcReader") Coroutine { ->
      withContext(Dispatchers.Main) {
        RadioProbes.startNfcReader(appContext.currentActivity) { tag -> sendEvent("onNfcTag", tag) }
      }
    }
    AsyncFunction("stopNfcReader") Coroutine { ->
      withContext(Dispatchers.Main) { RadioProbes.stopNfcReader(appContext.currentActivity) }
    }

    // Phase 0: integrity and lock signals ---------------------------------------------------
    AsyncFunction("getIntegritySignals") { IntegrityProbe.integrity(context) }
    AsyncFunction("getLockSignals") Coroutine { packages: List<String> -> IntegrityProbe.locks(context, packages) }
    AsyncFunction("getFoldState") Coroutine { -> SensorProbe.foldState(context) }

    // Phase 1: audio, vibration, flashlight, sensors ------------------------------------------
    AsyncFunction("getAudioRouting") { AudioProbe.routing(context) }
    AsyncFunction("setMediaVolume") { index: Int -> AudioProbe.setMediaVolume(context, index) }
    // The samples are a separate argument: a Uint8Array converts as a function argument but
    // not as a field of a record.
    AsyncFunction("runAudioCapture") Coroutine { o: AudioCaptureOptions, signal: ByteArray ->
      AudioProbe.capture(context, o.output, signal.takeIf { it.isNotEmpty() }, o.sampleRate, o.channels, o.inputSource, o.preRollMs, o.postRollMs, o.gain)
    }
    AsyncFunction("playSignal") Coroutine { o: PlaySignalOptions, signal: ByteArray ->
      AudioProbe.play(context, o.output, signal, o.sampleRate, o.gain)
    }
    AsyncFunction("getVibratorInfo") { AudioProbe.vibratorInfo(context) }
    AsyncFunction("vibrate") { pattern: List<Double> -> AudioProbe.vibrate(context, pattern) }
    AsyncFunction("runVibrationCapture") Coroutine { o: VibrationCaptureOptions ->
      AudioProbe.vibrationCapture(context, o.pattern, o.recordAudio, o.recordAccelerometer, o.sampleRate)
    }
    AsyncFunction("runTorchCapture") Coroutine { o: TorchCaptureOptions ->
      CameraProbe.torch(context, o.framesPerPhase, o.phases)
    }

    AsyncFunction("getSensorList") { SensorProbe.list(context) }
    AsyncFunction("recordSensors") Coroutine { o: SensorRecordOptions ->
      SensorProbe.record(context, o.kinds, o.durationMs, o.rateHz)
    }
    AsyncFunction("startSensorStream") { o: SensorStreamOptions ->
      SensorProbe.startStream(context, o.kinds, o.rateHz) { event -> sendEvent("onSensorData", event) }
    }
    AsyncFunction("stopSensorStream") { SensorProbe.stopStream(context) }

    // Phase 2: buttons and cameras --------------------------------------------------------
    AsyncFunction("startButtonMonitor") {
      ButtonMonitor.emitter = { event -> sendEvent("onButtonEvent", event) }
      ButtonMonitor.start(context)
    }
    AsyncFunction("stopButtonMonitor") {
      ButtonMonitor.stop(context)
      ButtonMonitor.emitter = null
    }
    AsyncFunction("getButtonEvents") { ButtonMonitor.events() }

    AsyncFunction("getCameraList") { CameraProbe.list(context) }
    AsyncFunction("cameraOpen") Coroutine { o: CameraOpenOptions ->
      CameraProbe.open(context, o.id, o.physicalId, o.width, o.height)
    }
    AsyncFunction("cameraGrab") Coroutine { o: CameraGrabOptions ->
      withContext(Dispatchers.Default) { CameraProbe.grab(o.count, o.intervalMs, o.focusDiopters, o.downscale) }
    }
    AsyncFunction("cameraClose") { CameraProbe.close() }

    View(AstlyCameraPreviewView::class) {}

    OnDestroy {
      runCatching { CameraProbe.close() }
      runCatching { SensorProbe.stopStream(context) }
      runCatching { ButtonMonitor.stop(context) }
    }
  }
}
