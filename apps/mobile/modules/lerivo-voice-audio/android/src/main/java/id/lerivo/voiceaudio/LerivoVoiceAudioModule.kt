package id.lerivo.voiceaudio

import android.Manifest
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class StartOptions : Record {
  @Field var inputSampleRateHz: Int = VoiceAudioEngine.INPUT_SAMPLE_RATE
  @Field var outputSampleRateHz: Int = VoiceAudioEngine.OUTPUT_SAMPLE_RATE
  @Field var chunkMs: Int = VoiceAudioEngine.CHUNK_MS
}

/**
 * Expo Modules surface for the native voice audio engine
 * (docs/bmad/12 §5.1). Android only; iOS has no implementation and
 * voiceLiveSupport() says so honestly instead of pretending.
 */
class LerivoVoiceAudioModule : Module() {
  private var engine: VoiceAudioEngine? = null

  private fun requireEngine(): VoiceAudioEngine {
    val existing = engine
    if (existing != null) return existing
    val context = appContext.reactContext
      ?: throw CodedException("no_context", "React context is not available.", null)
    val created = VoiceAudioEngine(context.applicationContext)
    created.listener = object : VoiceAudioEngine.Listener {
      override fun onMicChunk(data: ByteArray, level: Double) {
        sendEvent("onMicChunk", mapOf("data" to data, "level" to level))
      }

      override fun onLevel(input: Double, output: Double) {
        sendEvent("onLevel", mapOf("input" to input, "output" to output))
      }

      override fun onInterruption(reason: String) {
        sendEvent("onInterruption", mapOf("reason" to reason))
      }

      override fun onPlaybackOverflow(droppedMs: Int) {
        sendEvent("onPlaybackOverflow", mapOf("droppedMs" to droppedMs))
      }

      override fun onError(code: String, message: String) {
        sendEvent("onError", mapOf("code" to code, "message" to message))
      }
    }
    engine = created
    return created
  }

  override fun definition() = ModuleDefinition {
    Name("LerivoVoiceAudio")

    Events("onMicChunk", "onLevel", "onInterruption", "onPlaybackOverflow", "onError")

    Function("isAvailable") {
      true
    }

    AsyncFunction("getPermissionsAsync") { promise: expo.modules.kotlin.Promise ->
      Permissions.getPermissionsWithPermissionsManager(
        appContext.permissions, promise, Manifest.permission.RECORD_AUDIO
      )
    }

    AsyncFunction("requestPermissionsAsync") { promise: expo.modules.kotlin.Promise ->
      Permissions.askForPermissionsWithPermissionsManager(
        appContext.permissions, promise, Manifest.permission.RECORD_AUDIO
      )
    }

    AsyncFunction("startAsync") { options: StartOptions? ->
      // Sample rates are locked by the server contract; anything else
      // is rejected loudly instead of silently resampling wrong.
      if (options != null &&
        (options.inputSampleRateHz != VoiceAudioEngine.INPUT_SAMPLE_RATE ||
          options.outputSampleRateHz != VoiceAudioEngine.OUTPUT_SAMPLE_RATE ||
          options.chunkMs != VoiceAudioEngine.CHUNK_MS)
      ) {
        throw CodedException(
          "unsupported_options",
          "Only 16000 Hz in / 24000 Hz out / 40 ms chunks are supported.",
          null
        )
      }
      val permissions = appContext.permissions
      if (permissions != null &&
        !permissions.hasGrantedPermissions(Manifest.permission.RECORD_AUDIO)
      ) {
        throw CodedException(
          "mic_denied",
          "Microphone permission was not granted before start.",
          null
        )
      }
      try {
        val result = requireEngine().start()
        mapOf(
          "inputSampleRateHz" to result.inputSampleRateHz,
          "outputSampleRateHz" to result.outputSampleRateHz,
          "echoCancelerAvailable" to result.echoCancelerAvailable,
          "noiseSuppressorAvailable" to result.noiseSuppressorAvailable,
          "automaticGainControlAvailable" to result.automaticGainControlAvailable,
          "route" to result.route
        )
      } catch (e: VoiceAudioEngine.EngineException) {
        throw CodedException(e.code, e.message ?: "Voice audio failed to start.", e)
      }
    }

    AsyncFunction("stopAsync") {
      engine?.stop()
    }

    // Playback-only (TTS listening): no RECORD_AUDIO check or prompt
    // on this path — listening must never ask for the microphone.
    AsyncFunction("startPlaybackOnlyAsync") {
      try {
        requireEngine().startPlaybackOnly()
      } catch (e: VoiceAudioEngine.EngineException) {
        throw CodedException(e.code, e.message ?: "Audio playback failed to start.", e)
      }
    }

    AsyncFunction("stopPlaybackOnlyAsync") {
      engine?.stopPlaybackOnly()
    }

    Function("setMuted") { muted: Boolean ->
      engine?.setMuted(muted)
    }

    Function("enqueuePlayback") { pcm: ByteArray ->
      engine?.enqueuePlayback(pcm)
    }

    Function("flushPlayback") {
      engine?.flushPlayback()
    }

    OnDestroy {
      engine?.stop()
      engine = null
    }
  }
}
