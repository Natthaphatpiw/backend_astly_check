package expo.modules.astlydiagnostics.probes

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Plays a signal through one output and records the built-in microphones at the same time.
 * The recording comes back as raw float PCM; detection, SNR and distortion are computed in
 * TypeScript (packages/analysis), so this file never judges what it heard.
 */
object AudioProbe {
  private val externalOutputs = setOf(
    AudioDeviceInfo.TYPE_WIRED_HEADSET,
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
    AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
    AudioDeviceInfo.TYPE_USB_DEVICE,
    AudioDeviceInfo.TYPE_USB_HEADSET,
    AudioDeviceInfo.TYPE_HEARING_AID,
    26, // TYPE_BLE_HEADSET
    27 // TYPE_BLE_SPEAKER
  )

  private fun kind(type: Int): String = when (type) {
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "builtin_speaker"
    AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "builtin_earpiece"
    AudioDeviceInfo.TYPE_BUILTIN_MIC -> "builtin_mic"
    AudioDeviceInfo.TYPE_WIRED_HEADSET -> "wired_headset"
    AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "wired_headphones"
    AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_HEARING_AID, 26, 27 -> "bluetooth"
    AudioDeviceInfo.TYPE_HDMI -> "hdmi"
    AudioDeviceInfo.TYPE_TELEPHONY -> "telephony"
    else -> "other"
  }

  private fun describe(device: AudioDeviceInfo?): Map<String, Any?>? = device?.let {
    mapOf(
      "kind" to kind(it.type),
      "name" to it.productName?.toString(),
      "address" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) it.address else null,
      "channelCounts" to it.channelCounts.toList()
    )
  }

  private fun audioManager(context: Context) = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  @androidx.annotation.RequiresApi(Build.VERSION_CODES.P)
  private fun describeMicrophone(mic: android.media.MicrophoneInfo): Map<String, Any?> {
    val position = mic.position
    return mapOf(
      "id" to mic.id.toString(),
      "description" to mic.description,
      "position" to if (position == android.media.MicrophoneInfo.POSITION_UNKNOWN) {
        null
      } else {
        "%.3f,%.3f,%.3f".format(position.x, position.y, position.z)
      },
      "location" to when (mic.location) {
        android.media.MicrophoneInfo.LOCATION_MAINBODY -> "mainbody"
        android.media.MicrophoneInfo.LOCATION_MAINBODY_MOVABLE -> "mainbody_movable"
        android.media.MicrophoneInfo.LOCATION_PERIPHERAL -> "peripheral"
        else -> "unknown"
      }
    )
  }

  fun routing(context: Context): Map<String, Any?> {
    val manager = audioManager(context)
    val outputs = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
    val inputs = manager.getDevices(AudioManager.GET_DEVICES_INPUTS)
    val microphones = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      runCatching { manager.microphones.map { describeMicrophone(it) } }.getOrDefault(emptyList())
    } else {
      emptyList()
    }
    return mapOf(
      "outputs" to outputs.mapNotNull { describe(it) },
      "inputs" to inputs.mapNotNull { describe(it) },
      "microphones" to microphones,
      "hasSpeaker" to outputs.any { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER },
      "hasEarpiece" to outputs.any { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE },
      "externalAudioConnected" to outputs.any { it.type in externalOutputs },
      "mediaVolume" to manager.getStreamVolume(AudioManager.STREAM_MUSIC),
      "mediaVolumeMax" to manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC),
      "ringerMode" to when (manager.ringerMode) {
        AudioManager.RINGER_MODE_NORMAL -> "normal"
        AudioManager.RINGER_MODE_SILENT -> "silent"
        AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
        else -> null
      }
    )
  }

  fun setMediaVolume(context: Context, index: Int): Map<String, Any?> {
    val manager = audioManager(context)
    val max = manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    val previous = manager.getStreamVolume(AudioManager.STREAM_MUSIC)
    runCatching { manager.setStreamVolume(AudioManager.STREAM_MUSIC, index.coerceIn(0, max), 0) }
    return mapOf("previous" to previous, "current" to manager.getStreamVolume(AudioManager.STREAM_MUSIC), "max" to max)
  }

  /** Routing state changed for a capture, restored afterwards. */
  private class OutputRoute(
    val context: Context,
    val output: String
  ) {
    private val manager = audioManager(context)
    private var previousMode = manager.mode
    private var previousVoiceVolume = manager.getStreamVolume(AudioManager.STREAM_VOICE_CALL)
    private var changedMode = false

    fun device(): AudioDeviceInfo? {
      val wanted = if (output == "earpiece") AudioDeviceInfo.TYPE_BUILTIN_EARPIECE else AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
      return manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull { it.type == wanted }
    }

    @Suppress("DEPRECATION")
    fun apply() {
      if (output != "earpiece") return
      // The earpiece is only reachable in communication mode.
      previousMode = manager.mode
      previousVoiceVolume = manager.getStreamVolume(AudioManager.STREAM_VOICE_CALL)
      runCatching {
        manager.mode = AudioManager.MODE_IN_COMMUNICATION
        changedMode = true
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        device()?.let { runCatching { manager.setCommunicationDevice(it) } }
      } else {
        runCatching { manager.isSpeakerphoneOn = false }
      }
      runCatching {
        manager.setStreamVolume(AudioManager.STREAM_VOICE_CALL, manager.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL), 0)
      }
    }

    fun restore() {
      if (output != "earpiece") return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) runCatching { manager.clearCommunicationDevice() }
      runCatching { manager.setStreamVolume(AudioManager.STREAM_VOICE_CALL, previousVoiceVolume, 0) }
      if (changedMode) runCatching { manager.mode = previousMode }
    }
  }

  private fun buildTrack(output: String, samples: FloatArray, sampleRate: Int, gain: Double, route: OutputRoute): AudioTrack {
    val usage = if (output == "earpiece") AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_MEDIA
    val track = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
          .setSampleRate(sampleRate)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build()
      )
      .setTransferMode(AudioTrack.MODE_STATIC)
      .setBufferSizeInBytes(maxOf(samples.size * 4, 4096))
      .build()
    track.write(samples, 0, samples.size, AudioTrack.WRITE_BLOCKING)
    track.setVolume(gain.toFloat().coerceIn(0f, 1f))
    route.device()?.let { track.preferredDevice = it }
    return track
  }

  private fun sourceFor(context: Context, name: String): Pair<Int, String> {
    val manager = audioManager(context)
    return when (name) {
      "unprocessed" -> {
        val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N &&
          manager.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
        if (supported) MediaRecorder.AudioSource.UNPROCESSED to "unprocessed"
        else MediaRecorder.AudioSource.VOICE_RECOGNITION to "voice_recognition"
      }
      "camcorder" -> MediaRecorder.AudioSource.CAMCORDER to "camcorder"
      "voice_recognition" -> MediaRecorder.AudioSource.VOICE_RECOGNITION to "voice_recognition"
      else -> MediaRecorder.AudioSource.MIC to "mic"
    }
  }

  /** Tries the requested channel count, then mono. Returns null when the microphone is unavailable. */
  @SuppressLint("MissingPermission")
  private fun openRecorder(source: Int, sampleRate: Int, channels: Int): AudioRecord? {
    for (count in listOf(channels, 1).distinct()) {
      val mask = if (count == 2) AudioFormat.CHANNEL_IN_STEREO else AudioFormat.CHANNEL_IN_MONO
      val minBuffer = AudioRecord.getMinBufferSize(sampleRate, mask, AudioFormat.ENCODING_PCM_FLOAT)
      if (minBuffer <= 0) continue
      val record = runCatching {
        AudioRecord(source, sampleRate, mask, AudioFormat.ENCODING_PCM_FLOAT, maxOf(minBuffer, sampleRate * count * 4 / 4))
      }.getOrNull() ?: continue
      if (record.state == AudioRecord.STATE_INITIALIZED) return record
      record.release()
    }
    return null
  }

  @SuppressLint("MissingPermission")
  suspend fun capture(
    context: Context,
    output: String,
    signal: ByteArray?,
    sampleRate: Int,
    channels: Int,
    inputSource: String,
    preRollMs: Int,
    postRollMs: Int,
    gain: Double
  ): Map<String, Any?> = withContext(Dispatchers.IO) {
    fun failure(error: String) = mapOf(
      "sampleRate" to sampleRate,
      "channels" to 0,
      "frames" to 0,
      "pcm" to ByteArray(0),
      "playbackStartFrame" to null,
      "inputSourceUsed" to null,
      "inputDevice" to null,
      "outputDevice" to null,
      "activeMicrophones" to null,
      "error" to error
    )
    if (!context.hasPermission(Manifest.permission.RECORD_AUDIO)) return@withContext failure("permission_denied")

    val samples = if (output != "none" && signal != null) bytesToFloats(signal) else FloatArray(0)
    val (source, sourceName) = sourceFor(context, inputSource)
    val record = openRecorder(source, sampleRate, channels) ?: return@withContext failure("busy")
    val actualChannels = record.channelCount
    val preFrames = sampleRate * preRollMs / 1000
    val totalFrames = preFrames + samples.size + sampleRate * postRollMs / 1000
    val pcm = FloatArray(totalFrames * actualChannels)

    val route = OutputRoute(context, output)
    var track: AudioTrack? = null
    var playbackStart: Int? = null
    var framesRead = 0
    try {
      if (samples.isNotEmpty()) {
        route.apply()
        track = buildTrack(output, samples, sampleRate, gain, route)
      }
      record.startRecording()
      if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) return@withContext failure("busy")
      val chunk = (sampleRate / 50) * actualChannels // 20 ms
      // Which physical microphones feed this recording; the answer is only valid while recording.
      var activeMicrophones: List<Map<String, Any?>>? = null
      while (framesRead < totalFrames) {
        if (track != null && playbackStart == null && framesRead >= preFrames) {
          track.play()
          playbackStart = framesRead
        }
        val wanted = minOf(chunk, (totalFrames - framesRead) * actualChannels)
        val read = record.read(pcm, framesRead * actualChannels, wanted, AudioRecord.READ_BLOCKING)
        if (read <= 0) break
        framesRead += read / actualChannels
        if (activeMicrophones == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && framesRead >= sampleRate / 10) {
          activeMicrophones = runCatching { record.activeMicrophones.map { describeMicrophone(it) } }.getOrDefault(emptyList())
        }
      }
      mapOf(
        "sampleRate" to record.sampleRate,
        "channels" to actualChannels,
        "frames" to framesRead,
        "pcm" to floatsToBytes(pcm, framesRead * actualChannels),
        "playbackStartFrame" to playbackStart,
        "inputSourceUsed" to sourceName,
        "inputDevice" to describe(record.routedDevice),
        "outputDevice" to describe(track?.routedDevice),
        "activeMicrophones" to activeMicrophones,
        "error" to null
      )
    } catch (_: Exception) {
      failure("failed")
    } finally {
      runCatching { record.stop() }
      record.release()
      track?.let {
        runCatching { it.stop() }
        it.release()
      }
      route.restore()
    }
  }

  suspend fun play(context: Context, output: String, signal: ByteArray, sampleRate: Int, gain: Double): Map<String, Any?> =
    withContext(Dispatchers.IO) {
      val samples = bytesToFloats(signal)
      if (samples.isEmpty()) return@withContext mapOf("error" to null)
      val route = OutputRoute(context, output)
      var track: AudioTrack? = null
      try {
        route.apply()
        track = buildTrack(output, samples, sampleRate, gain, route)
        track.play()
        Thread.sleep(samples.size * 1000L / sampleRate + 150)
        mapOf("error" to null)
      } catch (_: Exception) {
        mapOf("error" to "failed")
      } finally {
        track?.let {
          runCatching { it.stop() }
          it.release()
        }
        route.restore()
      }
    }

  // -------------------------------------------------------------------------------------------
  // Vibration
  // -------------------------------------------------------------------------------------------

  private fun vibrator(context: Context): Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
  } else {
    @Suppress("DEPRECATION")
    context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
  }

  fun vibratorInfo(context: Context): Map<String, Any?> {
    val vibrator = vibrator(context)
    return mapOf(
      "hasVibrator" to (vibrator?.hasVibrator() == true),
      "hasAmplitudeControl" to (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vibrator?.hasAmplitudeControl() == true)
    )
  }

  /** Alternating off/on durations, starting with off. Alarm usage so silent mode does not mute it. */
  fun vibrate(context: Context, pattern: List<Double>) {
    val vibrator = vibrator(context) ?: return
    if (!vibrator.hasVibrator() || pattern.isEmpty()) return
    val timings = pattern.map { it.toLong().coerceAtLeast(0) }.toLongArray()
    if (Build.VERSION.SDK_INT >= 33) {
      vibrator.vibrate(
        VibrationEffect.createWaveform(timings, -1),
        VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM)
      )
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      @Suppress("DEPRECATION")
      vibrator.vibrate(
        VibrationEffect.createWaveform(timings, -1),
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
      )
    } else {
      @Suppress("DEPRECATION")
      vibrator.vibrate(timings, -1)
    }
  }

  /** Records the microphone and the accelerometer while a vibration pattern plays. */
  @SuppressLint("MissingPermission")
  suspend fun vibrationCapture(
    context: Context,
    pattern: List<Double>,
    recordAudio: Boolean,
    recordAccelerometer: Boolean,
    sampleRate: Int
  ): Map<String, Any?> = withContext(Dispatchers.IO) {
    val hasVibrator = vibrator(context)?.hasVibrator() == true
    fun result(start: Double?, rate: Int?, audio: ByteArray?, accel: ByteArray?, error: String?) = mapOf(
      "hasVibrator" to hasVibrator,
      "patternStartMs" to start,
      "audioSampleRate" to rate,
      "audioPcm" to audio,
      "accelSamples" to accel,
      "error" to error
    )
    if (!hasVibrator) return@withContext result(null, null, null, null, "unsupported")

    val patternMs = pattern.sum().toLong()
    val leadMs = 400L
    val totalMs = leadMs + patternMs + 500L
    val startNs = SystemClock.elapsedRealtimeNanos()

    // Accelerometer on its own thread at the fastest rate the device allows.
    val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    val accelerometer = if (recordAccelerometer) sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) else null
    val accelRecords = FloatRecords(4, 4096)
    val sensorThread = HandlerThread("AstlyVibrationSensor").apply { start() }
    val listener = object : SensorEventListener {
      override fun onSensorChanged(event: SensorEvent) {
        val t = (event.timestamp - startNs) / 1_000_000.0
        val tMs = if (t in -1000.0..120_000.0) t else elapsedMs(startNs)
        accelRecords.add(tMs.toFloat(), event.values[0], event.values[1], event.values[2])
      }

      override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }
    accelerometer?.let {
      sensorManager.registerListener(listener, it, SensorManager.SENSOR_DELAY_FASTEST, Handler(sensorThread.looper))
    }

    val record = if (recordAudio && context.hasPermission(Manifest.permission.RECORD_AUDIO)) {
      openRecorder(sourceFor(context, "unprocessed").first, sampleRate, 1)
    } else {
      null
    }
    val totalFrames = (sampleRate * totalMs / 1000).toInt()
    val pcm = if (record != null) FloatArray(totalFrames) else null
    var framesRead = 0
    var patternStart: Double? = null
    try {
      record?.startRecording()
      val recordStartNs = SystemClock.elapsedRealtimeNanos()
      if (record != null && pcm != null) {
        val chunk = sampleRate / 50
        while (framesRead < totalFrames) {
          if (patternStart == null && framesRead >= sampleRate * leadMs / 1000) {
            vibrate(context, pattern)
            patternStart = framesRead * 1000.0 / sampleRate
          }
          val read = record.read(pcm, framesRead, minOf(chunk, totalFrames - framesRead), AudioRecord.READ_BLOCKING)
          if (read <= 0) break
          framesRead += read
        }
      } else {
        Thread.sleep(leadMs)
        vibrate(context, pattern)
        patternStart = elapsedMs(recordStartNs)
        Thread.sleep(patternMs + 500L)
      }
      // Accelerometer times count from startNs; shift them so that every time in the result
      // counts from the start of the recording, like patternStartMs and the audio frames.
      val offsetMs = ((recordStartNs - startNs) / 1_000_000.0).toFloat()
      result(
        patternStart,
        if (record != null) record.sampleRate else null,
        pcm?.let { floatsToBytes(it, framesRead) },
        if (accelerometer != null) accelRecords.toBytes(shiftFirst = -offsetMs) else null,
        null
      )
    } catch (_: Exception) {
      result(null, null, null, null, "failed")
    } finally {
      record?.let {
        runCatching { it.stop() }
        it.release()
      }
      sensorManager.unregisterListener(listener)
      sensorThread.quitSafely()
    }
  }
}
