import { TripAudioModule } from '../../modules/trip-audio';

/**
 * Whether a phone call (cellular, FaceTime, WhatsApp...) is ringing, dialling, connected or on
 * hold. Only that yes/no is ever known: not who, not how long, and it is not stored or sent.
 * False when the native module isn't in the build, so sound then works as it did before.
 */
export function isCallActive(): boolean {
  try {
    return TripAudioModule?.isCallActive() === true;
  } catch {
    return false;
  }
}

/** Calls `listener` when a call starts (`true`) and when the last one ends (`false`). */
export function subscribeCallState(listener: (active: boolean) => void): () => void {
  try {
    const subscription = TripAudioModule?.addListener('onCallChange', ({ active }) =>
      listener(active),
    );
    return () => subscription?.remove();
  } catch {
    return () => undefined;
  }
}
