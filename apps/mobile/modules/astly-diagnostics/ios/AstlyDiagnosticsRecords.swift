import ExpoModulesCore
import Foundation

// Option objects from JavaScript. Field names and meanings follow the `*Options` types in
// src/AstlyDiagnostics.types.ts. A field JavaScript leaves out keeps the default here.

struct CpuBenchmarkOptions: Record {
  @Field var rounds: Int = 0
  /// May arrive as a signed 32-bit number; only the bit pattern matters.
  @Field var seed: Int = 0
  @Field var threads: Int = 1
}

/// MemoryTestOptions and StorageTestOptions.
struct ByteCountOptions: Record {
  @Field var bytes: Int = 0
}

struct PingOptions: Record {
  @Field var transport: String = "wifi"
  @Field var url: String = ""
  @Field var timeoutMs: Double = 5000
}

struct WifiScanOptions: Record {
  @Field var timeoutMs: Double = 0
}

/// BluetoothScanOptions and GnssOptions.
struct DurationOptions: Record {
  @Field var durationMs: Double = 0
}

struct AudioCaptureOptions: Record {
  @Field var output: String = "none"
  @Field var sampleRate: Double = 48000
  @Field var channels: Int = 1
  @Field var inputSource: String = "unprocessed"
  @Field var preRollMs: Double = 0
  @Field var postRollMs: Double = 0
  @Field var gain: Double = 1
}

struct PlaySignalOptions: Record {
  @Field var output: String = "speaker"
  @Field var sampleRate: Double = 48000
  @Field var gain: Double = 1
}

struct VibrationCaptureOptions: Record {
  @Field var pattern: [Double] = []
  @Field var recordAudio: Bool = true
  @Field var recordAccelerometer: Bool = true
  @Field var sampleRate: Double = 48000
}

struct TorchCaptureOptions: Record {
  @Field var framesPerPhase: Int = 0
  @Field var phases: [String] = []
}

struct SensorRecordOptions: Record {
  @Field var kinds: [String] = []
  @Field var durationMs: Double = 0
  @Field var rateHz: Double = 50
}

struct SensorStreamOptions: Record {
  @Field var kinds: [String] = []
  @Field var rateHz: Double = 20
}

struct CameraOpenOptions: Record {
  @Field var id: String = ""
  /// iOS opens physical lenses directly, so this is always null here.
  @Field var physicalId: String? = nil
  @Field var width: Int = 1280
  @Field var height: Int = 720
}

struct CameraGrabOptions: Record {
  @Field var count: Int = 1
  @Field var intervalMs: Double = 0
  @Field var focusDiopters: Double? = nil
  @Field var downscale: Int = 1
}
