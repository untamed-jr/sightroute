package app.sightroute.tripaudio

import android.content.Context
import android.media.AudioManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val EVENT_CALL_CHANGE = "onCallChange"

/**
 * Whether a call is active, from the phone's audio mode: ringing, a cellular call, or an app call
 * (WhatsApp, Meet). It needs no permission and says nothing about the call.
 *
 * Changes are pushed on Android 12 and later (OnModeChangedListener). Before that there is no
 * listener, so JavaScript asks before each sound and while a line is spoken.
 *
 * Speech and chimes stay with expo-speech and expo-audio on Android.
 */
class TripAudioModule : Module() {
  private var modeListener: Any? = null

  @Volatile
  private var lastSent = false

  private val audioManager: AudioManager?
    get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  override fun definition() =
    ModuleDefinition {
      Name("SightrouteTripAudio")

      Events(EVENT_CALL_CHANGE)

      Function("isCallActive") { isCallActive() }

      OnCreate { startListening() }

      OnDestroy { stopListening() }
    }

  /** Every mode above MODE_NORMAL is a ringing, screened, cellular or app call. */
  private fun isCallActive(): Boolean = (audioManager?.mode ?: AudioManager.MODE_NORMAL) > AudioManager.MODE_NORMAL

  private fun startListening() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val context = appContext.reactContext ?: return
    val manager = audioManager ?: return
    lastSent = isCallActive()
    val listener =
      AudioManager.OnModeChangedListener { mode ->
        val active = mode > AudioManager.MODE_NORMAL
        if (active != lastSent) {
          lastSent = active
          sendEvent(EVENT_CALL_CHANGE, mapOf("active" to active))
        }
      }
    manager.addOnModeChangedListener(context.mainExecutor, listener)
    modeListener = listener
  }

  private fun stopListening() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    (modeListener as? AudioManager.OnModeChangedListener)?.let {
      audioManager?.removeOnModeChangedListener(it)
    }
    modeListener = null
  }
}
