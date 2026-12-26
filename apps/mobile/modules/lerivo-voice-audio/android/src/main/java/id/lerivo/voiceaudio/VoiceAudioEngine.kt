package id.lerivo.voiceaudio

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import java.util.ArrayDeque
import kotlin.math.sqrt

/**
 * Full-duplex voice audio for one live session (docs/bmad/12 §5.2).
 *
 * Capture: AudioRecord VOICE_COMMUNICATION, PCM16 mono 16 kHz, 40 ms
 * chunks, platform AEC/NS/AGC when the device offers them (reported,
 * never claimed). Playback: AudioTrack MODE_STREAM, PCM16 mono 24 kHz,
 * USAGE_VOICE_COMMUNICATION (required so the platform AEC has the
 * far-end reference), bounded queue, flushPlayback() for barge-in with
 * a generation counter so chunks enqueued before a flush but delivered
 * after it are dropped instead of played.
 *
 * All callbacks fire on engine threads; the module forwards them as
 * Expo events. Nothing here knows about WebSocket or the protocol.
 */
class VoiceAudioEngine(private val context: Context) {

  interface Listener {
    fun onMicChunk(data: ByteArray, level: Double)
    fun onLevel(input: Double, output: Double)
    fun onInterruption(reason: String)
    fun onPlaybackOverflow(droppedMs: Int)
    fun onError(code: String, message: String)
  }

  data class StartResult(
    val inputSampleRateHz: Int,
    val outputSampleRateHz: Int,
    val echoCancelerAvailable: Boolean,
    val noiseSuppressorAvailable: Boolean,
    val automaticGainControlAvailable: Boolean,
    val route: String
  )

  class EngineException(val code: String, message: String) : Exception(message)

  companion object {
    const val INPUT_SAMPLE_RATE = 16000
    const val OUTPUT_SAMPLE_RATE = 24000
    const val CHUNK_MS = 40
    const val CHUNK_BYTES = INPUT_SAMPLE_RATE * 2 * CHUNK_MS / 1000 // 1280
    /** Bounded playback queue: 2 s of 24 kHz PCM16 (docs/bmad/12 §5.1). */
    const val MAX_QUEUE_BYTES = OUTPUT_SAMPLE_RATE * 2 * 2 // 96000
  }

  var listener: Listener? = null

  private val audioManager =
    context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val mainHandler = Handler(Looper.getMainLooper())

  private var record: AudioRecord? = null
  private var track: AudioTrack? = null
  private var echoCanceler: AcousticEchoCanceler? = null
  private var noiseSuppressor: NoiseSuppressor? = null
  private var gainControl: AutomaticGainControl? = null
  private var focusRequest: AudioFocusRequest? = null
  private var previousMode = AudioManager.MODE_NORMAL
  private var previousSpeakerphone = false

  @Volatile private var running = false
  /** Playback-only mode (TTS listening): AudioTrack, no AudioRecord,
   *  so no RECORD_AUDIO permission is needed or requested. */
  @Volatile private var playbackOnly = false
  @Volatile private var muted = false
  @Volatile private var generation = 0L
  private var captureThread: Thread? = null
  private var playbackThread: Thread? = null

  // Playback queue guarded by queueLock; entries carry their generation.
  private val queueLock = Object()
  private val queue = ArrayDeque<Pair<Long, ByteArray>>()
  private var queuedBytes = 0

  @Volatile private var inputLevel = 0.0
  @Volatile private var outputLevel = 0.0
  @Volatile private var lastLevelEmitMs = 0L

  private val noisyReceiver = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context?, intent: Intent?) {
      if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY && running) {
        listener?.onInterruption("noisy")
      }
    }
  }

  private val deviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
      if (running) {
        applyRoute()
        listener?.onInterruption("route_change")
      }
    }

    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
      if (running) {
        applyRoute()
        listener?.onInterruption("route_change")
      }
    }
  }

  private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
    if (!running && !playbackOnly) return@OnAudioFocusChangeListener
    when (change) {
      AudioManager.AUDIOFOCUS_LOSS,
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
        // Conversation audio must not play under a phone call, ducked
        // or not: flush and let the session layer end politely.
        flushPlayback()
        listener?.onInterruption("focus_loss")
      }
    }
  }

  @Synchronized
  fun start(): StartResult {
    if (running) {
      throw EngineException("already_started", "Voice audio is already running.")
    }
    // A live session supersedes TTS playback-only on the same engine.
    if (playbackOnly) stopPlaybackOnly()

    val minRecordBuffer = AudioRecord.getMinBufferSize(
      INPUT_SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    if (minRecordBuffer <= 0) {
      throw EngineException(
        "input_unsupported",
        "This device does not support 16 kHz mono PCM capture."
      )
    }
    val recordBuffer = maxOf(minRecordBuffer * 2, CHUNK_BYTES * 4)
    val rec = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION,
        INPUT_SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        recordBuffer
      )
    } catch (e: SecurityException) {
      throw EngineException("mic_denied", "Microphone permission was not granted.")
    }
    if (rec.state != AudioRecord.STATE_INITIALIZED) {
      rec.release()
      throw EngineException(
        "input_unavailable",
        "The microphone could not be opened (in use by another app?)."
      )
    }

    val trk = try {
      // USAGE_VOICE_COMMUNICATION so the platform AEC has the far-end
      // reference during a live session.
      createTrack(AudioAttributes.USAGE_VOICE_COMMUNICATION)
    } catch (e: EngineException) {
      rec.release()
      throw e
    }

    // Platform voice processing on the capture session. Availability is
    // reported honestly; absence is not an error (headset still works).
    var aec = false
    var ns = false
    var agc = false
    if (AcousticEchoCanceler.isAvailable()) {
      echoCanceler = AcousticEchoCanceler.create(rec.audioSessionId)?.also {
        it.enabled = true
        aec = it.enabled
      }
    }
    if (NoiseSuppressor.isAvailable()) {
      noiseSuppressor = NoiseSuppressor.create(rec.audioSessionId)?.also {
        it.enabled = true
        ns = it.enabled
      }
    }
    if (AutomaticGainControl.isAvailable()) {
      gainControl = AutomaticGainControl.create(rec.audioSessionId)?.also {
        it.enabled = true
        agc = it.enabled
      }
    }

    previousMode = audioManager.mode
    @Suppress("DEPRECATION")
    previousSpeakerphone = audioManager.isSpeakerphoneOn
    audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
    requestFocus()
    applyRoute()

    record = rec
    track = trk
    muted = false
    generation += 1
    synchronized(queueLock) {
      queue.clear()
      queuedBytes = 0
    }
    running = true

    context.registerReceiver(
      noisyReceiver,
      IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
    )
    audioManager.registerAudioDeviceCallback(deviceCallback, mainHandler)

    trk.play()
    rec.startRecording()
    if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
      stop()
      throw EngineException(
        "input_unavailable",
        "The microphone did not start recording (permission revoked?)."
      )
    }

    captureThread = Thread({ captureLoop(rec) }, "lerivo-voice-capture").apply {
      isDaemon = true
      start()
    }
    playbackThread = Thread({ playbackLoop(trk) }, "lerivo-voice-playback").apply {
      isDaemon = true
      start()
    }

    return StartResult(
      inputSampleRateHz = INPUT_SAMPLE_RATE,
      outputSampleRateHz = OUTPUT_SAMPLE_RATE,
      echoCancelerAvailable = aec,
      noiseSuppressorAvailable = ns,
      automaticGainControlAvailable = agc,
      route = currentRoute()
    )
  }

  private fun createTrack(usage: Int): AudioTrack {
    val minTrackBuffer = AudioTrack.getMinBufferSize(
      OUTPUT_SAMPLE_RATE,
      AudioFormat.CHANNEL_OUT_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    if (minTrackBuffer <= 0) {
      throw EngineException(
        "output_unsupported",
        "This device does not support 24 kHz mono PCM playback."
      )
    }
    // ~200 ms of 24 kHz PCM16, at least the platform minimum.
    val trackBuffer = maxOf(minTrackBuffer, OUTPUT_SAMPLE_RATE * 2 / 5)
    val trk = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(usage)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(OUTPUT_SAMPLE_RATE)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build()
      )
      .setBufferSizeInBytes(trackBuffer)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    if (trk.state != AudioTrack.STATE_INITIALIZED) {
      trk.release()
      throw EngineException("output_unavailable", "Audio playback could not be opened.")
    }
    return trk
  }

  /**
   * Playback-only start for TTS listening: AudioTrack on the media
   * route, no AudioRecord, no communication mode, and crucially no
   * RECORD_AUDIO permission check or prompt. enqueuePlayback /
   * flushPlayback then work exactly as in a live session, bounded by
   * the same 2 s queue (the JS side feeds it gradually).
   */
  @Synchronized
  fun startPlaybackOnly() {
    if (running || playbackOnly) return
    val trk = createTrack(AudioAttributes.USAGE_MEDIA)
    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(attrs)
      .setOnAudioFocusChangeListener(focusListener, mainHandler)
      .setWillPauseWhenDucked(true)
      .build()
    focusRequest = request
    audioManager.requestAudioFocus(request)
    track = trk
    generation += 1
    synchronized(queueLock) {
      queue.clear()
      queuedBytes = 0
    }
    playbackOnly = true
    trk.play()
    playbackThread = Thread({ playbackLoop(trk) }, "lerivo-tts-playback").apply {
      isDaemon = true
      start()
    }
  }

  @Synchronized
  fun stopPlaybackOnly() {
    if (!playbackOnly) return
    playbackOnly = false
    generation += 1
    synchronized(queueLock) {
      queue.clear()
      queuedBytes = 0
      queueLock.notifyAll()
    }
    playbackThread?.join(500)
    playbackThread = null
    track?.let {
      try {
        it.pause()
        it.flush()
        it.stop()
      } catch (_: IllegalStateException) {
      }
      it.release()
    }
    track = null
    focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    focusRequest = null
    outputLevel = 0.0
  }

  @Synchronized
  fun stop() {
    if (playbackOnly) {
      stopPlaybackOnly()
      return
    }
    if (!running && record == null && track == null) return
    running = false
    generation += 1
    synchronized(queueLock) {
      queue.clear()
      queuedBytes = 0
      queueLock.notifyAll()
    }
    try {
      context.unregisterReceiver(noisyReceiver)
    } catch (_: IllegalArgumentException) {
      // Not registered (start failed partway); nothing to undo.
    }
    audioManager.unregisterAudioDeviceCallback(deviceCallback)

    captureThread?.join(500)
    playbackThread?.join(500)
    captureThread = null
    playbackThread = null

    record?.let {
      try {
        it.stop()
      } catch (_: IllegalStateException) {
      }
      it.release()
    }
    record = null
    track?.let {
      try {
        it.pause()
        it.flush()
        it.stop()
      } catch (_: IllegalStateException) {
      }
      it.release()
    }
    track = null

    echoCanceler?.release(); echoCanceler = null
    noiseSuppressor?.release(); noiseSuppressor = null
    gainControl?.release(); gainControl = null

    focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    focusRequest = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audioManager.clearCommunicationDevice()
    } else {
      @Suppress("DEPRECATION")
      audioManager.isSpeakerphoneOn = previousSpeakerphone
    }
    audioManager.mode = previousMode
    inputLevel = 0.0
    outputLevel = 0.0
  }

  fun setMuted(value: Boolean) {
    muted = value
    if (value) inputLevel = 0.0
  }

  /** Non-blocking. Overflow drops the oldest audio and reports it. */
  fun enqueuePlayback(pcm: ByteArray) {
    if ((!running && !playbackOnly) || pcm.isEmpty()) return
    var droppedMs = 0
    synchronized(queueLock) {
      // Drop whole oldest chunks until the new one fits the bound.
      while (queuedBytes + pcm.size > MAX_QUEUE_BYTES && queue.isNotEmpty()) {
        val (_, dropped) = queue.removeFirst()
        queuedBytes -= dropped.size
        droppedMs += dropped.size * 1000 / (OUTPUT_SAMPLE_RATE * 2)
      }
      if (pcm.size > MAX_QUEUE_BYTES) {
        // A single frame larger than the whole queue: keep its tail,
        // the newest audio is the only part still worth hearing.
        val tail = pcm.copyOfRange(pcm.size - MAX_QUEUE_BYTES, pcm.size)
        droppedMs += (pcm.size - tail.size) * 1000 / (OUTPUT_SAMPLE_RATE * 2)
        queue.addLast(generation to tail)
        queuedBytes += tail.size
      } else {
        queue.addLast(generation to pcm)
        queuedBytes += pcm.size
      }
      queueLock.notifyAll()
    }
    if (droppedMs > 0) listener?.onPlaybackOverflow(droppedMs)
  }

  /** Barge-in: drop queued audio and what the track already buffered. */
  fun flushPlayback() {
    generation += 1
    synchronized(queueLock) {
      queue.clear()
      queuedBytes = 0
      queueLock.notifyAll()
    }
    track?.let {
      try {
        it.pause()
        it.flush()
        if (running || playbackOnly) it.play()
      } catch (_: IllegalStateException) {
        // Track stopped concurrently; stop() owns teardown.
      }
    }
    outputLevel = 0.0
  }

  private fun captureLoop(rec: AudioRecord) {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    val buffer = ByteArray(CHUNK_BYTES)
    while (running) {
      var filled = 0
      while (running && filled < CHUNK_BYTES) {
        val read = rec.read(buffer, filled, CHUNK_BYTES - filled)
        if (read < 0) {
          if (running) {
            listener?.onError("capture_failed", "Microphone capture failed (code $read).")
          }
          return
        }
        filled += read
      }
      if (!running) break
      // Mute = no frames at all (mirrors web; silence would reset the
      // server idle timer and change provider VAD behaviour).
      if (muted) {
        inputLevel = 0.0
        continue
      }
      val chunk = buffer.copyOf()
      val level = rmsLevel(chunk)
      inputLevel = level
      listener?.onMicChunk(chunk, level)
      emitLevelThrottled()
    }
  }

  private fun playbackLoop(trk: AudioTrack) {
    Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
    while (running || playbackOnly) {
      val entry: Pair<Long, ByteArray>
      synchronized(queueLock) {
        while ((running || playbackOnly) && queue.isEmpty()) {
          try {
            queueLock.wait(200)
          } catch (_: InterruptedException) {
            return
          }
        }
        if (!running && !playbackOnly) return
        entry = queue.removeFirst()
        queuedBytes -= entry.second.size
      }
      // Generation check: enqueued before a flush, delivered after it.
      if (entry.first != generation) continue
      outputLevel = rmsLevel(entry.second)
      emitLevelThrottled()
      var offset = 0
      while ((running || playbackOnly) && offset < entry.second.size) {
        if (entry.first != generation) break // flushed mid-write
        val written = trk.write(
          entry.second, offset, entry.second.size - offset,
          AudioTrack.WRITE_BLOCKING
        )
        if (written < 0) {
          if (running || playbackOnly) {
            listener?.onError("playback_failed", "Audio playback failed (code $written).")
          }
          return
        }
        offset += written
      }
      if (queue.isEmpty()) outputLevel = 0.0
    }
  }

  private fun emitLevelThrottled() {
    val now = System.currentTimeMillis()
    if (now - lastLevelEmitMs >= 100) {
      lastLevelEmitMs = now
      listener?.onLevel(inputLevel, outputLevel)
    }
  }

  private fun rmsLevel(pcm: ByteArray): Double {
    val samples = pcm.size / 2
    if (samples == 0) return 0.0
    var sum = 0.0
    var i = 0
    while (i + 1 < pcm.size) {
      // PCM16 little-endian, explicit.
      val sample = (pcm[i].toInt() and 0xFF) or (pcm[i + 1].toInt() shl 8)
      val normalized = sample.toShort().toDouble() / 32768.0
      sum += normalized * normalized
      i += 2
    }
    return sqrt(sum / samples).coerceIn(0.0, 1.0)
  }

  private fun requestFocus() {
    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(attrs)
      .setOnAudioFocusChangeListener(focusListener, mainHandler)
      .setWillPauseWhenDucked(true)
      .build()
    focusRequest = request
    audioManager.requestAudioFocus(request)
  }

  /**
   * Headset/Bluetooth wins over speaker; otherwise speaker (a tutor
   * session is not a phone call held to the ear). The system-selected
   * communication device is honoured when one is already chosen.
   */
  private fun applyRoute() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = audioManager.availableCommunicationDevices
      val preferred = devices.firstOrNull {
        it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
          it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
          it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
          it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
          it.type == AudioDeviceInfo.TYPE_USB_HEADSET
      } ?: devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
      if (preferred != null) audioManager.setCommunicationDevice(preferred)
    } else {
      @Suppress("DEPRECATION")
      val wired = audioManager.isWiredHeadsetOn
      @Suppress("DEPRECATION")
      audioManager.isSpeakerphoneOn = !wired && !audioManager.isBluetoothScoOn
    }
  }

  private fun currentRoute(): String {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return when (audioManager.communicationDevice?.type) {
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "earpiece"
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_USB_HEADSET -> "wired"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_BLE_HEADSET -> "bluetooth"
        else -> "unknown"
      }
    }
    @Suppress("DEPRECATION")
    return when {
      audioManager.isBluetoothScoOn -> "bluetooth"
      audioManager.isWiredHeadsetOn -> "wired"
      audioManager.isSpeakerphoneOn -> "speaker"
      else -> "earpiece"
    }
  }
}
