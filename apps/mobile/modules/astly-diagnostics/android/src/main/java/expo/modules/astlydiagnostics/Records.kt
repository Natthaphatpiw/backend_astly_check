package expo.modules.astlydiagnostics

import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

// Option objects passed from JavaScript. Field names and defaults mirror the option types in
// src/AstlyDiagnostics.types.ts.

class CpuBenchmarkOptions : Record {
  @Field val rounds: Int = 40_000_000

  // A JavaScript number; seeds above 2^31 do not fit in Int.
  @Field val seed: Double = 0.0

  @Field val threads: Int = 4
}

class ByteCountOptions : Record {
  @Field val bytes: Double = 0.0
}

class PingOptions : Record {
  @Field val transport: String = "wifi"

  @Field val url: String = ""

  @Field val timeoutMs: Int = 5000
}

class TimeoutOptions : Record {
  @Field val timeoutMs: Int = 5000
}

class DurationOptions : Record {
  @Field val durationMs: Int = 5000
}

class AudioCaptureOptions : Record {
  @Field val output: String = "none"

  @Field val sampleRate: Int = 48_000

  @Field val channels: Int = 1

  @Field val inputSource: String = "unprocessed"

  @Field val preRollMs: Int = 300

  @Field val postRollMs: Int = 300

  @Field val gain: Double = 0.7
}

class PlaySignalOptions : Record {
  @Field val output: String = "speaker"

  @Field val sampleRate: Int = 48_000

  @Field val gain: Double = 0.7
}

class VibrationCaptureOptions : Record {
  @Field val pattern: List<Double> = emptyList()

  @Field val recordAudio: Boolean = true

  @Field val recordAccelerometer: Boolean = true

  @Field val sampleRate: Int = 48_000
}

class TorchCaptureOptions : Record {
  @Field val framesPerPhase: Int = 6

  @Field val phases: List<String> = listOf("off", "on", "off")
}

class SensorRecordOptions : Record {
  @Field val kinds: List<String> = emptyList()

  @Field val durationMs: Int = 2000

  @Field val rateHz: Int = 100
}

class SensorStreamOptions : Record {
  @Field val kinds: List<String> = emptyList()

  @Field val rateHz: Int = 50
}

class CameraOpenOptions : Record {
  @Field val id: String = ""

  @Field val physicalId: String? = null

  @Field val width: Int = 640

  @Field val height: Int = 480
}

class CameraGrabOptions : Record {
  @Field val count: Int = 1

  @Field val intervalMs: Int = 100

  @Field val focusDiopters: Double? = null

  @Field val downscale: Int = 4
}
