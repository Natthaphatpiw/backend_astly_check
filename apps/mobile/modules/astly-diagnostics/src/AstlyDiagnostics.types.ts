/**
 * The probe contract. Every function declared here exists on both platforms with the same
 * shape. Probes return what they measured and nothing else: no thresholds, no scores, no
 * pass/fail. Change this file first, then the Swift and Kotlin implementations.
 *
 * Conventions for every probe:
 * - A value the platform cannot provide is `null`, never a guess. Kotlin and Swift may leave
 *   such keys out; the TypeScript wrapper in index.ts turns missing keys into null.
 * - A probe that cannot run returns its normal shape with `error` set to a short machine code
 *   ("permission_denied", "unsupported", "busy", "timeout", ...). It only rejects for
 *   programming errors, so one failing probe never stops an inspection.
 * - Times inside one result are milliseconds relative to the start of that probe call.
 * - Bulk samples travel as little-endian binary in a Uint8Array (Kotlin `ByteArray`, Swift
 *   `Data`), because a JavaScript array of numbers is far slower across the bridge.
 *
 * iOS note: `totalStorageBytes` and `freeStorageBytes` come from a required-reason API declared
 * under reason 85F4.1 (display to the person using the device). Apple forbids sending those
 * values, or anything derived from them, off the device. Show them in the app; never upload them.
 */

export type Platform = 'android' | 'ios';

/** Short machine code describing why a probe did not run or ran partially. */
export type ProbeError =
  | 'permission_denied'
  | 'unsupported'
  | 'disabled'
  | 'busy'
  | 'timeout'
  | 'no_network'
  | 'io_error'
  | 'failed'
  | (string & {});

// ---------------------------------------------------------------------------------------------
// Phase 0: static facts
// ---------------------------------------------------------------------------------------------

/** Hardware features the OS declares. Android: PackageManager.hasSystemFeature. iOS: derived. */
export type DeviceFeatures = {
  telephony: boolean;
  wifi: boolean;
  bluetooth: boolean;
  bluetoothLe: boolean;
  nfc: boolean;
  gps: boolean;
  camera: boolean;
  cameraFront: boolean;
  cameraFlash: boolean;
  microphone: boolean;
  fingerprint: boolean;
  face: boolean;
  iris: boolean;
  /** Android: `FEATURE_SENSOR_BAROMETER`. */
  barometer: boolean;
  compass: boolean;
  gyroscope: boolean;
  proximity: boolean;
  lightSensor: boolean;
};

export type DeviceInfo = {
  platform: Platform;
  /** Android `Build.MANUFACTURER` ("vivo"); iOS "Apple". */
  manufacturer: string | null;
  /** Android `Build.BRAND`. */
  brand: string | null;
  /** Raw model code: `hw.machine` on iOS ("iPhone14,2"), `Build.MODEL` on Android ("V2514"). */
  model: string;
  /**
   * Commercial name when the OS publishes one (Android vendor properties such as
   * `ro.vivo.market.name`). Null when unknown; never guessed.
   */
  marketName: string | null;
  /** Android `Build.DEVICE`, `Build.PRODUCT`, `Build.HARDWARE`, `Build.BOARD`. */
  device: string | null;
  product: string | null;
  hardware: string | null;
  board: string | null;
  osName: string;
  osVersion: string;
  /** Android API level. */
  sdkInt: number | null;
  /** Android only, for example "2026-09-01". */
  securityPatch: string | null;
  /** Android `Build.DISPLAY`; iOS the OS build number when available. */
  buildId: string | null;
  /** Android `Build.TYPE` ("user", "userdebug", "eng"). */
  buildType: string | null;
  /** Android `Build.TAGS` ("release-keys", "test-keys"). */
  buildTags: string | null;
  cpuAbis: string[];
  processorCount: number;
  /** Per core, from cpufreq. Null where the kernel hides it. */
  cpuMaxFreqKHz: (number | null)[];
  /** Android 12+ only. */
  socManufacturer: string | null;
  socModel: string | null;
  totalMemoryBytes: number;
  /** Android `MemoryInfo.availMem`. Null on iOS, which only reports what this app may use. */
  availableMemoryBytes: number | null;
  /** iOS: the data volume. Android: the /data partition, which is smaller than the advertised size. */
  totalStorageBytes: number | null;
  freeStorageBytes: number | null;
  isEmulator: boolean;
  deviceType: 'phone' | 'tablet' | 'unknown';
  features: DeviceFeatures;
};

/**
 * A fixed integer workload. Every thread runs the same seed, so every checksum must be equal,
 * and equal to the value TypeScript expects for these options.
 */
export type CpuBenchmarkOptions = { rounds: number; seed: number; threads: number };
export type CpuBenchmarkResult = {
  rounds: number;
  threads: number;
  singleThreadMs: number;
  /** Wall time for all threads running at once. */
  multiThreadMs: number;
  /** Unsigned 32-bit checksums as decimal strings: the single run first, then one per thread. */
  checksums: string[];
  error: ProbeError | null;
};

export type MemoryTestOptions = { bytes: number };
export type MemoryTestResult = {
  bytes: number;
  writeMs: number;
  readMs: number;
  mismatches: number;
  error: ProbeError | null;
};

export type StorageTestOptions = { bytes: number };
export type StorageTestResult = {
  bytes: number;
  writeMs: number;
  readMs: number;
  /** True when every byte read back matched what was written. */
  match: boolean;
  freeBytesBefore: number | null;
  error: ProbeError | null;
};

export type DisplayInfo = {
  widthPx: number;
  heightPx: number;
  densityDpi: number | null;
  xdpi: number | null;
  ydpi: number | null;
  refreshRateHz: number | null;
  supportedRefreshRatesHz: number[];
  /** "hdr10", "hdr10_plus", "hlg", "dolby_vision". */
  hdrTypes: string[];
  isWideColorGamut: boolean | null;
  /** Android: `Settings.System.SCREEN_BRIGHTNESS` scaled to 0-1. iOS: `UIScreen.brightness`. */
  brightness: number | null;
};

export type BatteryStatus = 'charging' | 'discharging' | 'full' | 'not_charging' | 'unknown';
export type BatteryPlug = 'ac' | 'usb' | 'wireless' | 'dock' | 'none' | 'unknown';
export type BatteryHealth =
  | 'good'
  | 'overheat'
  | 'dead'
  | 'over_voltage'
  | 'cold'
  | 'failure'
  | 'unknown';

export type BatteryInfo = {
  levelPercent: number | null;
  status: BatteryStatus;
  plugged: BatteryPlug;
  /** Android only; iOS does not expose battery health to apps. */
  health: BatteryHealth | null;
  voltageMv: number | null;
  temperatureC: number | null;
  technology: string | null;
  /** Android 14+ (`BatteryManager.EXTRA_CYCLE_COUNT`). */
  cycleCount: number | null;
  /** Remaining charge in microampere-hours, as the fuel gauge reports it. */
  chargeCounterUah: number | null;
  /** Instantaneous current in microamperes. The sign convention differs between vendors. */
  currentNowUa: number | null;
  currentAverageUa: number | null;
  /** Design capacity the vendor declares in the power profile. */
  designCapacityMah: number | null;
  lowPowerMode: boolean | null;
};

// ---------------------------------------------------------------------------------------------
// Phase 0: radios
// ---------------------------------------------------------------------------------------------

export type SimState = 'absent' | 'ready' | 'locked' | 'not_ready' | 'error' | 'unknown';

export type NetworkState = {
  activeTransport: 'wifi' | 'cellular' | 'ethernet' | 'vpn' | 'other' | 'none';
  wifi: {
    feature: boolean;
    enabled: boolean | null;
    connected: boolean;
    /** The OS checked that the link reaches the internet. */
    validated: boolean;
    rssiDbm: number | null;
    linkSpeedMbps: number | null;
    frequencyMhz: number | null;
  };
  cellular: {
    feature: boolean;
    simState: SimState;
    activeSimCount: number | null;
    /** 0-4 bars as the OS computes them. */
    signalLevel: number | null;
    signalDbm: number | null;
    /** A cellular data network is currently usable by apps. */
    dataNetworkAvailable: boolean;
    operatorPresent: boolean;
  };
};

export type PingOptions = { transport: 'wifi' | 'cellular'; url: string; timeoutMs: number };
export type PingResult = {
  transport: 'wifi' | 'cellular';
  /** The OS gave us a network of that transport to bind to. */
  networkAvailable: boolean;
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  error: ProbeError | null;
};

export type WifiScanOptions = { timeoutMs: number };
export type WifiScanResult = {
  accessPointCount: number | null;
  strongestRssiDbm: number | null;
  error: ProbeError | null;
};

export type BluetoothScanOptions = { durationMs: number };
export type BluetoothScanResult = {
  feature: boolean;
  leFeature: boolean;
  enabled: boolean | null;
  scanned: boolean;
  deviceCount: number;
  strongestRssiDbm: number | null;
  error: ProbeError | null;
};

export type GnssSample = {
  tMs: number;
  visible: number;
  usedInFix: number;
  /** Carrier-to-noise density of the strongest satellites, dB-Hz, strongest first (max 8). */
  cn0: number[];
};

export type GnssOptions = { durationMs: number };
export type GnssResult = {
  feature: boolean;
  providerEnabled: boolean;
  /** False on iOS: satellites are not visible to apps there. */
  satelliteDataAvailable: boolean;
  firstFixMs: number | null;
  /** Accuracy of the best fix. Coordinates are never returned. */
  bestAccuracyM: number | null;
  samples: GnssSample[];
  constellations: string[];
  error: ProbeError | null;
};

export type NfcState = { feature: boolean; enabled: boolean | null; readerModeSupported: boolean };
export type NfcTagEvent = {
  /** Technology class names such as "NfcA", "IsoDep", "MifareUltralight". */
  techList: string[];
  idLength: number;
  tMs: number;
};

// ---------------------------------------------------------------------------------------------
// Phase 0: device integrity and lock signals
// ---------------------------------------------------------------------------------------------

export type IntegritySignals = {
  emulator: boolean;
  emulatorSignals: string[];
  /** su binaries (Android) or jailbreak files (iOS) that exist. */
  rootPaths: string[];
  testKeys: boolean;
  /** Android `ro.boot.verifiedbootstate`: "green", "yellow", "orange", "red". */
  verifiedBootState: string | null;
  /** Android `ro.boot.flash.locked` / `ro.boot.vbmeta.device_state`. */
  bootloaderLocked: boolean | null;
  debuggableBuild: boolean | null;
  adbEnabled: boolean | null;
  developerOptionsEnabled: boolean | null;
  /** Classes of hooking frameworks that resolve (Xposed, Frida gadget). */
  hookSignals: string[];
};

export type DeviceAdmin = {
  packageName: string;
  label: string | null;
  isDeviceOwner: boolean;
  isProfileOwner: boolean;
};

export type InstalledApp = {
  packageName: string;
  label: string | null;
  enabled: boolean | null;
};

/** SIM slot state: Android `TelephonyManager.getSimState(slot)`, lower-cased. */
export type SimSlotState =
  | 'absent'
  | 'ready'
  | 'pin_required'
  | 'puk_required'
  | 'network_locked'
  | 'not_ready'
  | 'perm_disabled'
  | 'card_io_error'
  | 'card_restricted'
  | 'unknown';

export type LockSignals = {
  /** False on iOS, which exposes none of these. */
  supported: boolean;
  activeAdmins: DeviceAdmin[];
  /** Android 14+ `DeviceLockManager.getKioskApps()`. Null when the API is missing or refused. */
  kioskApps: string[] | null;
  /** `UserManager.hasUserRestriction` for restrictions a lender or MDM typically sets. */
  userRestrictions: Record<string, boolean>;
  /** A screen lock (PIN, pattern, password, biometric) is set. */
  deviceSecure: boolean | null;
  /** Which of the packages passed to getLockSignals are installed. */
  installedLockApps: InstalledApp[];
  /**
   * Vendor properties that publish a financing-lock state, such as Samsung's `knox.kg.state`.
   * Only readable keys appear; a missing key means the system did not let the app read it.
   */
  vendorProps: Record<string, string>;
  /** Android 11+ `isOrganizationOwnedDeviceWithManagedProfile`. */
  organizationOwned: boolean | null;
  telephony: boolean;
  /** One entry per SIM slot. */
  simStates: SimSlotState[];
};

/** Hinge of a foldable. Android `Sensor.TYPE_HINGE_ANGLE`; never foldable on iOS. */
export type FoldState = {
  foldable: boolean;
  /** Angle between the two halves: 0 shut, about 180 flat open. Null when it could not be read. */
  hingeAngleDeg: number | null;
};

// ---------------------------------------------------------------------------------------------
// Phase 1: audio, vibration, flashlight, sensors at rest
// ---------------------------------------------------------------------------------------------

export type AudioDeviceKind =
  | 'builtin_speaker'
  | 'builtin_earpiece'
  | 'builtin_mic'
  | 'wired_headset'
  | 'wired_headphones'
  | 'usb'
  | 'bluetooth'
  | 'hdmi'
  | 'telephony'
  | 'other';

export type AudioDeviceDesc = {
  kind: AudioDeviceKind;
  name: string | null;
  address: string | null;
  channelCounts: number[];
};

/** Android `MicrophoneInfo`; iOS `AVAudioSessionDataSourceDescription`. */
export type MicrophoneDesc = {
  id: string;
  description: string | null;
  /** "bottom", "top", "back", "front", or the raw platform value. */
  position: string | null;
  location: 'mainbody' | 'mainbody_movable' | 'peripheral' | 'unknown';
};

export type AudioRouting = {
  outputs: AudioDeviceDesc[];
  inputs: AudioDeviceDesc[];
  microphones: MicrophoneDesc[];
  hasSpeaker: boolean;
  hasEarpiece: boolean;
  /** Something other than the built-in speaker and microphones is connected. */
  externalAudioConnected: boolean;
  mediaVolume: number | null;
  mediaVolumeMax: number | null;
  ringerMode: 'normal' | 'silent' | 'vibrate' | null;
};

export type SetVolumeResult = { previous: number | null; current: number | null; max: number | null };

/**
 * The samples to play travel as the second argument of runAudioCapture and playSignal, not in
 * the options: Expo converts a Uint8Array only as a direct argument, not inside an object.
 * They are mono float32 little-endian at `sampleRate`; an empty array plays nothing.
 */
export type AudioCaptureOptions = {
  /** 'none' records without playing, for the noise floor and the speak-into-the-mic fallback. */
  output: 'speaker' | 'earpiece' | 'none';
  sampleRate: number;
  /** 2 asks for two microphones at once; the platform may fall back to 1 (see the result). */
  channels: 1 | 2;
  inputSource: 'unprocessed' | 'camcorder' | 'mic' | 'voice_recognition';
  /** Recording before playback starts and after it ends. */
  preRollMs: number;
  postRollMs: number;
  /** Linear gain applied to `signal` by the player, 0-1. */
  gain: number;
};

export type AudioCaptureResult = {
  sampleRate: number;
  channels: number;
  frames: number;
  /** Float32 little-endian, interleaved when channels is 2. */
  pcm: Uint8Array;
  /** Frame of the recording at which playback was started, as far as the platform can tell. */
  playbackStartFrame: number | null;
  inputSourceUsed: string | null;
  inputDevice: AudioDeviceDesc | null;
  outputDevice: AudioDeviceDesc | null;
  /** Physical microphones that fed this recording (Android 9+ `AudioRecord.getActiveMicrophones`). */
  activeMicrophones: MicrophoneDesc[] | null;
  error: ProbeError | null;
};

export type PlaySignalOptions = {
  output: 'speaker' | 'earpiece';
  sampleRate: number;
  gain: number;
};

export type VibratorInfo = { hasVibrator: boolean; hasAmplitudeControl: boolean };

export type VibrationCaptureOptions = {
  /** Alternating off/on durations in ms, starting with off, as Android `VibrationEffect.createWaveform`. */
  pattern: number[];
  recordAudio: boolean;
  recordAccelerometer: boolean;
  sampleRate: number;
};

export type VibrationCaptureResult = {
  hasVibrator: boolean;
  /** Time the vibration pattern was started, relative to the start of the recording. */
  patternStartMs: number | null;
  audioSampleRate: number | null;
  /** Mono float32 little-endian. */
  audioPcm: Uint8Array | null;
  /** Float32 little-endian records of [tMs, x, y, z] in m/s². */
  accelSamples: Uint8Array | null;
  error: ProbeError | null;
};

export type TorchCaptureOptions = {
  /** Frames to keep per phase after the exposure has settled. */
  framesPerPhase: number;
  /** Torch state of each phase, for example ['off', 'on', 'off']. */
  phases: ('off' | 'on')[];
};

export type TorchFrame = { tMs: number; torch: boolean; meanLuma: number; exposureNs: number | null; iso: number | null };
export type TorchCaptureResult = {
  cameraId: string | null;
  flashAvailable: boolean;
  /** Exposure was locked (or set manually) for the whole capture. */
  exposureLocked: boolean;
  frames: TorchFrame[];
  error: ProbeError | null;
};

export type SensorKind =
  | 'accelerometer'
  | 'gyroscope'
  | 'magnetometer'
  | 'barometer'
  | 'light'
  | 'proximity'
  | 'gravity'
  | 'rotation_vector';

export type SensorDesc = {
  kind: SensorKind;
  name: string;
  vendor: string | null;
  maxRange: number | null;
  resolution: number | null;
  minDelayUs: number | null;
  isWakeUp: boolean | null;
};

export type SensorRecordOptions = { kinds: SensorKind[]; durationMs: number; rateHz: number };

/**
 * One recording per available sensor. Units: m/s² (accelerometer, gravity), rad/s (gyroscope),
 * µT (magnetometer), hPa (barometer), lux (light), cm (proximity), unitless (rotation_vector).
 */
export type SensorRecording = {
  kind: SensorKind;
  name: string;
  /** Float32 little-endian records of [tMs, v0, v1, v2]; unused values are 0. */
  samples: Uint8Array;
  count: number;
  /** Number of meaningful values per record: 3 for vectors, 1 for light, proximity, barometer. */
  valuesPerSample: number;
  maxRange: number | null;
};

export type SensorStreamEvent = { kind: SensorKind; tMs: number; values: number[] };

// ---------------------------------------------------------------------------------------------
// Phase 2: buttons, cameras
// ---------------------------------------------------------------------------------------------

export type ButtonEventType =
  | 'volume_up'
  | 'volume_down'
  | 'volume_changed'
  | 'screen_off'
  | 'screen_on'
  | 'other_key';

export type ButtonEvent = {
  type: ButtonEventType;
  tMs: number;
  /** Android key code for key events. */
  keyCode: number | null;
  /** Media volume after a `volume_changed` event. */
  volume: number | null;
};

export type CameraDesc = {
  /** Id to pass to cameraOpen. For a lens inside a logical multi-camera, the logical id. */
  id: string;
  /** Set when this entry is one lens of a logical camera, opened through `physicalId`. */
  physicalId: string | null;
  facing: 'back' | 'front' | 'external';
  focalLengthsMm: number[];
  apertures: number[];
  sensorWidthMm: number | null;
  sensorHeightMm: number | null;
  pixelWidth: number | null;
  pixelHeight: number | null;
  /** 0 for fixed focus. */
  minFocusDistanceDiopters: number | null;
  hasFlash: boolean;
  hasOis: boolean;
  /** Android hardware level ("legacy", "limited", "full", "level_3", "external"). */
  hardwareLevel: string | null;
  isLogicalMultiCamera: boolean;
  /** Raw capability names: "manual_sensor", "depth_output", "logical_multi_camera", ... */
  capabilities: string[];
};

export type CameraOpenOptions = { id: string; physicalId: string | null; width: number; height: number };
export type CameraOpenResult = { ok: boolean; previewAttached: boolean; width: number | null; height: number | null; error: ProbeError | null };

export type CameraGrabOptions = {
  count: number;
  intervalMs: number;
  /** Null keeps continuous autofocus. A number turns autofocus off and sets this distance. */
  focusDiopters: number | null;
  /** Each luma frame is the full frame divided by this factor in both directions. */
  downscale: number;
};

export type CameraFrame = {
  tMs: number;
  width: number;
  height: number;
  /** 8-bit luma, row-major, width × height bytes. */
  luma: Uint8Array;
  exposureNs: number | null;
  iso: number | null;
  focusDiopters: number | null;
  afState: string | null;
};

export type CameraGrabResult = { frames: CameraFrame[]; error: ProbeError | null };

// ---------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------

export type AstlyDiagnosticsEvents = {
  onSensorData: (event: SensorStreamEvent) => void;
  onButtonEvent: (event: ButtonEvent) => void;
  onNfcTag: (event: NfcTagEvent) => void;
};
