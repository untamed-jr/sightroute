import type { CameraType, Units } from '@sightroute/core';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { getLanguage, subscribeLanguage, type Language } from '../i18n/language';
import { navStrings } from '../i18n/nav';
import { spokenDistance } from '../i18n/spoken';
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
 * iOS: `useApplicationAudioSession: false` lets the system run speech in its own audio session,
 * which lowers ("ducks") music for the length of the line and restores it afterwards.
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

let shared: SpeechQueue | undefined;

function queue(): SpeechQueue {
  shared ??= createSpeechQueue(expoSpeechDriver);
  return shared;
}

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
