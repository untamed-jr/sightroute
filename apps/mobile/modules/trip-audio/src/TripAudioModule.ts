import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { TripAudioEvents } from './TripAudio.types';

declare class TripAudioNativeModule extends NativeModule<TripAudioEvents> {
  /** Whether any call is ringing, dialling, connected or on hold. Synchronous. */
  isCallActive(): boolean;
  /** iOS only: speaks a line in the voice prompt session. Ends with one `onSpeechEnd`. */
  speak?(id: string, text: string, language: string): void;
  /** iOS only: stops the line being spoken. */
  stopSpeaking?(): void;
  /** iOS only: names a sound file on the phone for `playSound`. */
  loadSound?(name: string, uri: string): void;
  /** iOS only: plays a loaded sound from the start in the voice prompt session. */
  playSound?(name: string): void;
}

/**
 * The native module, or `null` when it isn't in the binary: Jest, Expo Go, web, or a build made
 * before this module was added. Callers then use expo-speech and expo-audio, with no knowledge
 * of calls, as before.
 */
const TripAudioModule = requireOptionalNativeModule<TripAudioNativeModule>('SightrouteTripAudio');

export default TripAudioModule;
