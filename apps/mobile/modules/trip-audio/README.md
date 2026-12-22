# trip-audio

Guidance voice and alert chimes on iOS, and whether a phone call is active on iOS and Android.

- **iOS audio.** One owner of the app's audio session, set up as Apple's CarPlay Developer Guide
  ("Voice prompts") requires: `.playback`, mode `.voicePrompt`,
  `.interruptSpokenAudioAndMixWithOthers` and `.duckOthers`. It is activated just before a prompt
  and let go right after, so music comes back up. expo-speech and expo-audio can't do this
  (expo-speech's separate session has no mode, expo-audio's options have none either), so they are
  not used on iOS when this module is in the build. Android keeps using them.
- **Calls come first.** On iOS `CXCallObserver` covers cellular, FaceTime and other CallKit calls,
  with no permission. On Android it is `AudioManager.getMode()`, with no `READ_PHONE_STATE`. Only a
  yes/no is read. Nothing is stored or sent.
- **No "voice during calls" option.** In a call `promptStyle` is `.short`, for which Apple's guide
  says to play a tone and not a full prompt, and the session it requires lowers other audio.

`CXCallObserver` is part of CallKit, which Apple does not allow in the App Store in mainland China.
Remove it before offering the app there.

```ts
import { TripAudioModule } from '../../modules/trip-audio';

TripAudioModule?.isCallActive();
TripAudioModule?.addListener('onCallChange', ({ active }) => {});
TripAudioModule?.speak?.('1', 'Turn right.', 'en-US'); // iOS; ends with one `onSpeechEnd`
```

`TripAudioModule` is `null` in Jest and Expo Go. The app uses it through `src/nav/callState.ts`,
`src/nav/voice.ts` and `src/alerts/sounds.ts`.
