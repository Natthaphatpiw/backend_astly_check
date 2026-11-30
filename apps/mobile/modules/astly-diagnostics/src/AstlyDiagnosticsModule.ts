import { NativeModule, requireOptionalNativeModule } from 'expo';

import type {
  AstlyDiagnosticsEvents,
  AudioCaptureOptions,
  AudioCaptureResult,
  AudioRouting,
  BatteryInfo,
  BluetoothScanOptions,
  BluetoothScanResult,
  ButtonEvent,
  CameraDesc,
  CameraGrabOptions,
  CameraGrabResult,
  CameraOpenOptions,
  CameraOpenResult,
  CpuBenchmarkOptions,
  CpuBenchmarkResult,
  DeviceInfo,
  DisplayInfo,
  FoldState,
  GnssOptions,
  GnssResult,
  IntegritySignals,
  LockSignals,
  MemoryTestOptions,
  MemoryTestResult,
  NetworkState,
  NfcState,
  PingOptions,
  PingResult,
  PlaySignalOptions,
  SensorDesc,
  SensorRecording,
  SensorRecordOptions,
  SetVolumeResult,
  StorageTestOptions,
  StorageTestResult,
  TorchCaptureOptions,
  TorchCaptureResult,
  VibrationCaptureOptions,
  VibrationCaptureResult,
  VibratorInfo,
  WifiScanOptions,
  WifiScanResult,
} from './AstlyDiagnostics.types';

/**
 * The native module as Kotlin and Swift define it. Names here must match `AsyncFunction(...)`
 * in AstlyDiagnosticsModule.kt and AstlyDiagnosticsModule.swift exactly. Values the platform
 * cannot provide may arrive as null or be missing; read them with `?? null`.
 */
declare class AstlyDiagnosticsNativeModule extends NativeModule<AstlyDiagnosticsEvents> {
  getDeviceInfo(): Promise<DeviceInfo>;
  runCpuBenchmark(options: CpuBenchmarkOptions): Promise<CpuBenchmarkResult>;
  runMemoryTest(options: MemoryTestOptions): Promise<MemoryTestResult>;
  runStorageTest(options: StorageTestOptions): Promise<StorageTestResult>;
  getDisplayInfo(): Promise<DisplayInfo>;
  getBatteryInfo(): Promise<BatteryInfo>;

  getNetworkState(): Promise<NetworkState>;
  pingOverTransport(options: PingOptions): Promise<PingResult>;
  scanWifi(options: WifiScanOptions): Promise<WifiScanResult>;
  scanBluetooth(options: BluetoothScanOptions): Promise<BluetoothScanResult>;
  sampleGnss(options: GnssOptions): Promise<GnssResult>;
  getNfcState(): Promise<NfcState>;
  /** Starts reader mode; each tag arrives as an `onNfcTag` event until stopNfcReader. */
  startNfcReader(): Promise<{ started: boolean; error: string | null }>;
  stopNfcReader(): Promise<void>;

  getIntegritySignals(): Promise<IntegritySignals>;
  /** `packages`: the lock-app catalogue (LOCK_APP_PACKAGES); the result says which are installed. */
  getLockSignals(packages: string[]): Promise<LockSignals>;
  getFoldState(): Promise<FoldState>;

  getAudioRouting(): Promise<AudioRouting>;
  /** Sets the media stream volume to an absolute index (0..max). Unsupported on iOS. */
  setMediaVolume(index: number): Promise<SetVolumeResult>;
  /** `signal`: mono float32 samples to play (see AudioCaptureOptions); empty to only record. */
  runAudioCapture(options: AudioCaptureOptions, signal: Uint8Array): Promise<AudioCaptureResult>;
  playSignal(options: PlaySignalOptions, signal: Uint8Array): Promise<{ error: string | null }>;
  getVibratorInfo(): Promise<VibratorInfo>;
  /** Alternating off/on durations in ms, starting with off. */
  vibrate(pattern: number[]): Promise<void>;
  runVibrationCapture(options: VibrationCaptureOptions): Promise<VibrationCaptureResult>;
  runTorchCapture(options: TorchCaptureOptions): Promise<TorchCaptureResult>;

  getSensorList(): Promise<SensorDesc[]>;
  recordSensors(options: SensorRecordOptions): Promise<SensorRecording[]>;
  /** Streams `onSensorData` events, at most about 20 per second per sensor. */
  startSensorStream(options: { kinds: SensorRecordOptions['kinds']; rateHz: number }): Promise<void>;
  stopSensorStream(): Promise<void>;

  /** Records volume keys and screen on/off until stopButtonMonitor; also emits `onButtonEvent`. */
  startButtonMonitor(): Promise<void>;
  stopButtonMonitor(): Promise<void>;
  getButtonEvents(): Promise<ButtonEvent[]>;

  getCameraList(): Promise<CameraDesc[]>;
  /** Opens one lens and streams it to the AstlyCameraPreview view when one is mounted. */
  cameraOpen(options: CameraOpenOptions): Promise<CameraOpenResult>;
  cameraGrab(options: CameraGrabOptions): Promise<CameraGrabResult>;
  cameraClose(): Promise<void>;
}

// Optional lookup: the module is missing from Expo Go and from a development build made
// before the module was added. Importing must not crash the app in those cases.
export default requireOptionalNativeModule<AstlyDiagnosticsNativeModule>('AstlyDiagnostics');
