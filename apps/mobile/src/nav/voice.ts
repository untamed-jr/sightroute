import type { CameraType, Units } from '@sightroute/core';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { TripAudioModule } from '../../modules/trip-audio';
import type { SpeechEnd } from '../../modules/trip-audio';
import { getLanguage, subscribeLanguage, type Language } from '../i18n/language';
import { navStrings } from '../i18n/nav';
import { spokenDistance } from '../i18n/spoken';
import { isCallActive, subscribeCallState } from './callState';
import { pickSpeechLanguage, type VoiceInfo } from './speechLanguage';
import {
  createSpeechQueue,
  type SpeechDriver,
  type SpeechLine,
  type SpeechQueue,
} from './speechQueue';

/** The alert voice line, e.g. "License plate camera ahead, 500 feet". */
export function cameraVoiceLine(type: CameraType, distanceMeters: number, units: Units): string {
  return navStrings.cameraAhead(
    navStrings.cameraNames[type],
    spokenDistance(distanceMeters, units),
  );
}

/**
 * The tag each language is spoken in, once the phone's voice list has been read. Until then (or if
 * it can't be read) the first choice is used, so a line is never held up waiting for the list.
 */
const speechTags = new Map<Language, string>();

/**
 * The Spanish tag on iOS: every iPhone has a Mexican Spanish voice built in, so the voice list isn't
 * needed. It must not be asked for either. iOS can take minutes over it the first time, and
 * expo-speech reads it on the one queue every Expo module shares, so in Spanish the app's fonts (and
 * with them its first screen) waited behind it.
 */
export const IOS_SPANISH_VOICE = 'es-MX';

/**
 * Android: looks up which voice the phone has for the language in use, ahead of the first spoken
 * line.
 */
export async function prepareSpeechLanguage(
  language: Language = getLanguage(),
  listVoices: () => Promise<readonly VoiceInfo[]> = () => Speech.getAvailableVoicesAsync(),
): Promise<string> {
  if (language === 'en') return pickSpeechLanguage('en', undefined);
  let voices: readonly VoiceInfo[] | undefined;
  try {
    voices = await listVoices();
  } catch {
    voices = undefined;
  }
  const tag = pickSpeechLanguage(language, voices);
  speechTags.set(language, tag);
  return tag;
}

/** The tag to speak in right now. */
export function currentSpeechLanguage(): string {
  const language = getLanguage();
  if (language === 'es' && Platform.OS === 'ios') return IOS_SPANISH_VOICE;
  return speechTags.get(language) ?? pickSpeechLanguage(language, undefined);
}

// Android: read the voice list when Spanish becomes the language (and at start-up if it already is).
function prepareInBackground(): void {
  if (Platform.OS === 'android' && getLanguage() !== 'en')
    prepareSpeechLanguage().catch(() => undefined);
}
subscribeLanguage(prepareInBackground);
prepareInBackground();

/**
 * expo-speech as a queue driver. `onDone`, `onStopped` and `onError` all end the line.
 *
 * Android, and iOS builds without the trip-audio module. There, `useApplicationAudioSession: false`
 * lets the system run speech in its own audio session, which lowers ("ducks") other audio for the
 * length of the line. That session can't be given the voice prompt mode CarPlay asks for.
 */
export const expoSpeechDriver: SpeechDriver = {
  speak(text, onEnd) {
    Speech.speak(text, {
      language: currentSpeechLanguage(),
      useApplicationAudioSession: false,
      onDone: onEnd,
      onStopped: onEnd,
      onError: onEnd,
    });
  },
  stop() {
    Speech.stop().catch(() => undefined);
  },
};

/** What the test line reports: `call` means it wasn't spoken because of a phone call. */
export type VoiceTestResult = Pick<SpeechEnd, 'output'> & {
  outcome: SpeechEnd['outcome'] | 'call';
};

/** The test line waiting for its result. */
let test: { text: string; report: (result: VoiceTestResult) => void } | undefined;
let nextLineId = 1;

/**
 * iOS: speaks through the app's own audio session, set up as Apple requires for CarPlay voice
 * prompts (modules/trip-audio). Null when the build doesn't have it.
 */
export function createNativeSpeechDriver(
  native: typeof TripAudioModule,
  onEnded?: (text: string, end: SpeechEnd) => void,
): SpeechDriver | null {
  if (!native?.speak || !native.stopSpeaking) return null;
  const lines = new Map<string, { text: string; onEnd: () => void }>();
  native.addListener('onSpeechEnd', (end) => {
    const line = lines.get(end.id);
    if (!line) return;
    lines.delete(end.id);
    onEnded?.(line.text, end);
    line.onEnd();
  });
  return {
    speak(text, onEnd) {
      const id = String(nextLineId++);
      lines.set(id, { text, onEnd });
      try {
        native.speak?.(id, text, currentSpeechLanguage());
      } catch (error) {
        lines.delete(id);
        throw error;
      }
    },
    stop() {
      native.stopSpeaking?.();
    },
  };
}

function reportTest(text: string, result: VoiceTestResult): void {
  if (text !== test?.text) return;
  const { report } = test;
  test = undefined;
  report(result.outcome === 'blocked' && isCallActive() ? { outcome: 'call' } : result);
}

let shared: SpeechQueue | undefined;

function queue(): SpeechQueue {
  shared ??= createSpeechQueue(
    createNativeSpeechDriver(TripAudioModule, reportTest) ?? {
      speak: (text, onEnd) =>
        expoSpeechDriver.speak(text, () => {
          reportTest(text, { outcome: 'spoken' });
          onEnd();
        }),
      stop: expoSpeechDriver.stop,
    },
    { isBlocked: isCallActive },
  );
  return shared;
}

// Phone calls come first: stop at once and forget what was waiting. Lines that come up during the
// call are dropped by the queue, so the next one spoken after it is the next one that matters.
subscribeCallState((active) => {
  if (active) shared?.clear();
});

/** What hooks need from the voice: one shared queue for guidance and camera alerts. */
export interface Voice {
  say(line: SpeechLine): void;
  /** Stops speech now and forgets waiting lines (mute, end of trip). */
  silence(): void;
}

/** The app-wide voice. Navigation and camera alerts share it so they never overlap. */
export const voice: Voice = {
  say: (line) => queue().enqueue(line),
  silence: () => queue().clear(),
};

/** How long a test line may wait for the line before it. */
const TEST_TTL_MS = 8000;
/** By then the test line was dropped before its turn (muted, a call), so nothing will report it. */
const TEST_GIVE_UP_MS = 25_000;

/**
 * Settings → Test voice: speaks one line the way guidance is spoken, and reports how it went and
 * which kind of output it played on (iOS). `onEnd` is called at most once.
 */
export function testVoice(onEnd: (result: VoiceTestResult) => void): void {
  if (isCallActive()) {
    onEnd({ outcome: 'call' });
    return;
  }
  const text = navStrings.voiceTestSpoken;
  const mine = { text, report: onEnd };
  test = mine;
  setTimeout(() => {
    if (test === mine) reportTest(text, { outcome: 'stopped' });
  }, TEST_GIVE_UP_MS);
  voice.say({
    priority: 'navigation',
    key: 'test',
    text,
    expiresAt: Date.now() + TEST_TTL_MS,
  });
}
