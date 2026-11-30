import ExpoModulesCore
import Foundation

// The JavaScript-facing surface of the native probes. Keep this file to wiring: each probe
// lives in its own file under Probes/ and returns raw measurements only. Function names and
// argument order match src/AstlyDiagnosticsModule.ts.
//
// ExpoModulesCore runs every AsyncFunction on one serial queue shared by all modules, so the
// probes return at once and finish on their own queues, resolving the promise exactly once.
public class AstlyDiagnosticsModule: Module {
  private let nfcReader = NfcReader()
  private let buttonMonitor = ButtonMonitor()
  private let sensorStream = SensorStream()
  private let camera = CameraController()

  public func definition() -> ModuleDefinition {
    Name("AstlyDiagnostics")

    Events("onSensorData", "onButtonEvent", "onNfcTag")

    OnCreate {
      self.nfcReader.emit = { [weak self] event in
        self?.sendEvent("onNfcTag", event)
      }
      self.buttonMonitor.emit = { [weak self] event in
        self?.sendEvent("onButtonEvent", event)
      }
      self.sensorStream.emit = { [weak self] event in
        self?.sendEvent("onSensorData", event)
      }
    }

    OnDestroy {
      self.nfcReader.stop {}
      self.buttonMonitor.stop {}
      let stream = self.sensorStream
      DispatchQueue.main.async {
        stream.stop()
      }
      self.camera.close {}
    }

    // MARK: Phase 0: static facts

    AsyncFunction("getDeviceInfo") { (promise: Promise) in
      DeviceInfoProbe.read { promise.resolve($0) }
    }

    AsyncFunction("runCpuBenchmark") { (options: CpuBenchmarkOptions, promise: Promise) in
      CpuBenchmarkProbe.run(rounds: options.rounds, seed: options.seed, threads: options.threads) { promise.resolve($0) }
    }

    AsyncFunction("runMemoryTest") { (options: ByteCountOptions, promise: Promise) in
      MemoryTestProbe.run(bytes: options.bytes) { promise.resolve($0) }
    }

    AsyncFunction("runStorageTest") { (options: ByteCountOptions, promise: Promise) in
      StorageTestProbe.run(bytes: options.bytes) { promise.resolve($0) }
    }

    AsyncFunction("getDisplayInfo") { (promise: Promise) in
      DisplayProbe.read { promise.resolve($0) }
    }

    AsyncFunction("getBatteryInfo") { (promise: Promise) in
      BatteryProbe.read { promise.resolve($0) }
    }

    // MARK: Phase 0: radios

    AsyncFunction("getNetworkState") { (promise: Promise) in
      NetworkProbe.state { promise.resolve($0) }
    }

    AsyncFunction("pingOverTransport") { (options: PingOptions, promise: Promise) in
      TransportPing(transport: options.transport, url: options.url, timeoutMs: options.timeoutMs) {
        promise.resolve($0)
      }.start()
    }

    AsyncFunction("scanWifi") { (_: WifiScanOptions) -> [String: Any] in
      return NetworkProbe.scanWifiResult()
    }

    AsyncFunction("scanBluetooth") { (options: DurationOptions, promise: Promise) in
      BluetoothScan(durationMs: options.durationMs) { promise.resolve($0) }.start()
    }

    AsyncFunction("sampleGnss") { (options: DurationOptions, promise: Promise) in
      GnssSampler(durationMs: options.durationMs) { promise.resolve($0) }.start()
    }

    AsyncFunction("getNfcState") { () -> [String: Any] in
      return NfcReader.state()
    }

    AsyncFunction("startNfcReader") { (promise: Promise) in
      self.nfcReader.start { promise.resolve($0) }
    }

    AsyncFunction("stopNfcReader") { (promise: Promise) in
      self.nfcReader.stop { promise.resolve() }
    }

    // MARK: Phase 0: integrity and lock signals

    AsyncFunction("getIntegritySignals") { () -> [String: Any] in
      return IntegrityProbe.read()
    }

    // `packages` is the Android lock-app catalogue; iOS cannot look packages up and ignores it.
    AsyncFunction("getLockSignals") { (_: [String]) -> [String: Any] in
      return LockSignalsProbe.read()
    }

    // No iPhone or iPad folds.
    AsyncFunction("getFoldState") { () -> [String: Any] in
      return ["foldable": false, "hingeAngleDeg": NSNull()]
    }

    // MARK: Phase 1: audio, vibration, flashlight, sensors

    AsyncFunction("getAudioRouting") { (promise: Promise) in
      AudioRoutingProbe.read { promise.resolve($0) }
    }

    AsyncFunction("setMediaVolume") { (_: Double) -> [String: Any] in
      return AudioRoutingProbe.setMediaVolumeResult()
    }

    // The samples are a separate argument, matching Android, where a Uint8Array converts as a
    // function argument but not as a field of a record.
    AsyncFunction("runAudioCapture") { (options: AudioCaptureOptions, signal: Data, promise: Promise) in
      let probeOptions = AudioCaptureProbe.Options(
        output: options.output,
        signal: signal.isEmpty ? nil : signal,
        sampleRate: options.sampleRate,
        channels: options.channels,
        inputSource: options.inputSource,
        preRollMs: options.preRollMs,
        postRollMs: options.postRollMs,
        gain: options.gain
      )
      AudioCaptureProbe.run(probeOptions) { promise.resolve($0) }
    }

    AsyncFunction("playSignal") { (options: PlaySignalOptions, signal: Data, promise: Promise) in
      SignalPlaybackProbe.run(
        output: options.output,
        signal: signal,
        sampleRate: options.sampleRate,
        gain: options.gain
      ) { promise.resolve($0) }
    }

    AsyncFunction("getVibratorInfo") { () -> [String: Any] in
      return VibrationProbe.info()
    }

    AsyncFunction("vibrate") { (pattern: [Double], promise: Promise) in
      VibrationProbe.vibrate(pattern: pattern) { promise.resolve() }
    }

    AsyncFunction("runVibrationCapture") { (options: VibrationCaptureOptions, promise: Promise) in
      let probeOptions = VibrationProbe.CaptureOptions(
        pattern: options.pattern,
        recordAudio: options.recordAudio,
        recordAccelerometer: options.recordAccelerometer,
        sampleRate: options.sampleRate
      )
      VibrationProbe.capture(probeOptions) { promise.resolve($0) }
    }

    AsyncFunction("runTorchCapture") { (options: TorchCaptureOptions, promise: Promise) in
      self.camera.runTorch(framesPerPhase: options.framesPerPhase, phases: options.phases) { promise.resolve($0) }
    }

    AsyncFunction("getSensorList") { (promise: Promise) in
      SensorProbe.list { promise.resolve($0) }
    }

    AsyncFunction("recordSensors") { (options: SensorRecordOptions, promise: Promise) in
      SensorRecorder(kinds: options.kinds, durationMs: options.durationMs, rateHz: options.rateHz) {
        promise.resolve($0)
      }.run()
    }

    AsyncFunction("startSensorStream") { (options: SensorStreamOptions, promise: Promise) in
      let stream = self.sensorStream
      let kinds = options.kinds
      let rateHz = options.rateHz
      DispatchQueue.main.async {
        stream.start(kinds: kinds, rateHz: rateHz)
        promise.resolve()
      }
    }

    AsyncFunction("stopSensorStream") { (promise: Promise) in
      let stream = self.sensorStream
      DispatchQueue.main.async {
        stream.stop()
        promise.resolve()
      }
    }

    // MARK: Phase 2: buttons, cameras

    AsyncFunction("startButtonMonitor") { (promise: Promise) in
      self.buttonMonitor.start { promise.resolve() }
    }

    AsyncFunction("stopButtonMonitor") { (promise: Promise) in
      self.buttonMonitor.stop { promise.resolve() }
    }

    AsyncFunction("getButtonEvents") { () -> [[String: Any]] in
      return self.buttonMonitor.recordedEvents()
    }

    AsyncFunction("getCameraList") { (promise: Promise) in
      ProbeQueues.general.async {
        promise.resolve(CameraInventory.list())
      }
    }

    AsyncFunction("cameraOpen") { (options: CameraOpenOptions, promise: Promise) in
      self.camera.open(id: options.id, width: options.width, height: options.height) { promise.resolve($0) }
    }

    AsyncFunction("cameraGrab") { (options: CameraGrabOptions, promise: Promise) in
      self.camera.grab(
        count: options.count,
        intervalMs: options.intervalMs,
        focusDiopters: options.focusDiopters,
        downscale: options.downscale
      ) { promise.resolve($0) }
    }

    AsyncFunction("cameraClose") { (promise: Promise) in
      self.camera.close { promise.resolve() }
    }

    // The default view, found by `requireNativeView('AstlyDiagnostics')`.
    View(AstlyCameraPreviewView.self) {}
  }
}
