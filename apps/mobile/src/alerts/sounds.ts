import { Asset } from 'expo-asset';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

import chimeSource from '../../assets/sounds/chime.wav';
import softSource from '../../assets/sounds/soft.wav';
import { TripAudioModule } from '../../modules/trip-audio';
import { isCallActive, subscribeCallState } from '../nav/callState';

/**
 * Alert sounds. Both files are original sine-tone chimes made by `scripts/make-chimes.mjs`.
 * - chime: rising two-note chime when a camera comes up;
 * - soft: one quiet note for the closer reminder.
 */
export type AlertSound = 'chime' | 'soft';

/** Lengths of the sound files in ms; speech waits this long so it follows the chime. */
export const SOUND_DURATION_MS: Record<AlertSound, number> = { chime: 700, soft: 350 };

/** iOS builds with the trip-audio module. */
const nativeSounds =
  TripAudioModule?.loadSound && TripAudioModule.playSound ? TripAudioModule : null;

async function loadNative(sound: AlertSound, source: number): Promise<void> {
  try {
    const asset = await Asset.fromModule(source).downloadAsync();
    if (asset.localUri) nativeSounds?.loadSound?.(sound, asset.localUri);
  } catch {
    // No chime: alerts still show, speak and vibrate.
  }
}

const players: Partial<Record<AlertSound, AudioPlayer>> = {};

function player(sound: AlertSound): AudioPlayer {
  let p = players[sound];
  if (!p) {
    p = createAudioPlayer(sound === 'chime' ? chimeSource : softSource);
    players[sound] = p;
  }
  return p;
}

/**
 * Sets the audio session for a trip, the way navigation apps do:
 * - sounds play with the ringer switch on silent (the in-app mute button and the Sound setting
 *   are the controls), because a silenced camera alert defeats its purpose;
 * - other audio (music, podcasts) is lowered while a sound plays, not stopped;
 * - sounds keep playing when the app is in the background during a trip.
 * Also loads both players so the first alert isn't late.
 *
 * On iOS the trip-audio module does all this, chimes and voice in one session set up for CarPlay.
 * expo-audio is then left alone: two owners would switch the one session on and off under each
 * other.
 */
export async function prepareAlertAudio(): Promise<void> {
  if (nativeSounds) {
    await Promise.all([loadNative('chime', chimeSource), loadNative('soft', softSource)]);
    return;
  }
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      shouldPlayInBackground: true,
    });
    player('chime');
    player('soft');
  } catch {
    // No audio on this device or platform: alerts still show, speak and vibrate.
  }
}

/** Plays a sound from the start, except during a phone call. Never throws. */
export function playAlertSound(sound: AlertSound): void {
  if (isCallActive()) return;
  try {
    if (nativeSounds) {
      nativeSounds.playSound?.(sound);
      return;
    }
    const p = player(sound);
    p.seekTo(0).catch(() => undefined);
    p.play();
  } catch {
    // Sound is best effort.
  }
}

// A call cuts a chime off. Paused by us, expo-audio doesn't finish it after the call either.
subscribeCallState((active) => {
  if (!active) return;
  for (const p of Object.values(players)) {
    try {
      p.pause();
    } catch {
      // Already released.
    }
  }
});

/** Frees the players at the end of a trip. */
export function releaseAlertAudio(): void {
  for (const key of Object.keys(players) as AlertSound[]) {
    try {
      players[key]?.remove();
    } catch {
      // Already released.
    }
    delete players[key];
  }
}
