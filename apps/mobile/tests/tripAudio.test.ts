import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { SpeechEnd } from '../modules/trip-audio';

type Listener = (event: never) => void;

/** A stand-in for the native module; `ios: false` has only the call state, as on Android. */
function fakeNative({ ios }: { ios: boolean }) {
  const listeners = new Map<string, Set<Listener>>();
  const emit = (name: string, event: unknown) =>
    listeners.get(name)?.forEach((l) => l(event as never));
  const state = { call: false };
  return {
    module: {
      isCallActive: jest.fn(() => state.call),
      addListener(name: string, listener: Listener) {
        const set = listeners.get(name) ?? new Set<Listener>();
        listeners.set(name, set.add(listener));
        return { remove: () => set.delete(listener) };
      },
      ...(ios
        ? {
            speak: jest.fn<(id: string, text: string, language: string) => void>(),
            stopSpeaking: jest.fn(),
            loadSound: jest.fn(),
            playSound: jest.fn(),
          }
        : {}),
    },
    setCall(active: boolean) {
      state.call = active;
      emit('onCallChange', { active });
    },
    end: (end: SpeechEnd) => emit('onSpeechEnd', end),
  };
}

const player = { play: jest.fn(), pause: jest.fn(), remove: jest.fn(), seekTo: jest.fn() };
player.seekTo.mockImplementation(async () => undefined);

/** Loads voice.ts and sounds.ts fresh against `native` (null: the module isn't in the build). */
function load(native: ReturnType<typeof fakeNative> | null) {
  jest.resetModules();
  const speech = {
    speak: jest.fn<(text: string, options: object) => void>(),
    stop: jest.fn(async () => undefined),
  };
  const audio = {
    createAudioPlayer: jest.fn(() => player),
    setAudioModeAsync: jest.fn(async (_mode: object) => undefined),
  };
  jest.doMock('../modules/trip-audio', () => ({ TripAudioModule: native?.module ?? null }));
  jest.doMock('expo-speech', () => speech);
  jest.doMock('expo-audio', () => audio);
  jest.doMock('expo-asset', () => ({
    Asset: { fromModule: () => ({ downloadAsync: async () => ({ localUri: 'file:///a.wav' }) }) },
  }));
  /* eslint-disable @typescript-eslint/no-require-imports */
  const voice = require('../src/nav/voice') as typeof import('../src/nav/voice');
  const sounds = require('../src/alerts/sounds') as typeof import('../src/alerts/sounds');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { ...voice, ...sounds, speech, audio };
}

const line = (text: string) => ({ priority: 'navigation' as const, text });

describe('trip audio', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('iOS, with the module', () => {
    it('speaks and chimes through the module only, one line at a time', async () => {
      const native = fakeNative({ ios: true });
      const app = load(native);
      await app.prepareAlertAudio();
      app.playAlertSound('chime');
      app.voice.say(line('one'));
      app.voice.say(line('two'));
      expect(native.module.loadSound).toHaveBeenCalledWith('chime', 'file:///a.wav');
      expect(native.module.playSound).toHaveBeenCalledWith('chime');
      const speak = native.module.speak!;
      expect(speak.mock.calls.map((c) => c[1])).toEqual(['one']);
      native.end({ id: speak.mock.calls[0]![0], outcome: 'spoken' });
      expect(speak.mock.calls.map((c) => c[1])).toEqual(['one', 'two']);
      // Two owners of the one audio session would switch it off under each other.
      expect(app.audio.setAudioModeAsync).not.toHaveBeenCalled();
      expect(app.audio.createAudioPlayer).not.toHaveBeenCalled();
      expect(app.speech.speak).not.toHaveBeenCalled();
    });

    it('stops for a call, stays silent during it and speaks the next line after it', () => {
      const native = fakeNative({ ios: true });
      const app = load(native);
      const spoken = () => native.module.speak!.mock.calls.map((c) => c[1]);
      app.voice.say(line('before'));
      app.voice.say(line('waiting'));
      native.setCall(true);
      expect(native.module.stopSpeaking).toHaveBeenCalledTimes(1);
      app.voice.say(line('during'));
      app.playAlertSound('soft');
      expect(native.module.playSound).not.toHaveBeenCalled();
      native.setCall(false);
      jest.advanceTimersByTime(60_000);
      expect(spoken()).toEqual(['before']);
      app.voice.say(line('after'));
      app.playAlertSound('soft');
      expect(spoken()).toEqual(['before', 'after']);
      expect(native.module.playSound).toHaveBeenCalledTimes(1);
    });
  });

  describe('Android, where the module only knows about calls', () => {
    it('uses expo-speech and expo-audio, silent during a call', async () => {
      const native = fakeNative({ ios: false });
      const app = load(native);
      await app.prepareAlertAudio();
      app.playAlertSound('chime');
      app.voice.say(line('before'));
      native.setCall(true);
      // The chime is paused by us, so expo-audio doesn't resume it after the call.
      expect(player.pause).toHaveBeenCalled();
      expect(app.speech.stop).toHaveBeenCalledTimes(1);
      app.voice.say(line('during'));
      app.playAlertSound('chime');
      expect(player.play).toHaveBeenCalledTimes(1);
      native.setCall(false);
      app.voice.say(line('after'));
      expect(app.speech.speak.mock.calls.map((c) => c[0])).toEqual(['before', 'after']);
    });
  });

  it('works as before when the module is not in the build', async () => {
    const app = load(null);
    await app.prepareAlertAudio();
    app.playAlertSound('chime');
    app.voice.say(line('turn right'));
    expect(app.audio.setAudioModeAsync).toHaveBeenCalledWith({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      shouldPlayInBackground: true,
    });
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(app.speech.speak).toHaveBeenCalledWith(
      'turn right',
      expect.objectContaining({ useApplicationAudioSession: false }),
    );
  });

  describe('Test voice', () => {
    it('is spoken like guidance and reports where it played', () => {
      const native = fakeNative({ ios: true });
      const app = load(native);
      const report = jest.fn();
      app.testVoice(report);
      const [id] = native.module.speak!.mock.calls[0]!;
      native.end({ id, outcome: 'spoken', output: 'carplay' });
      expect(report.mock.calls).toEqual([
        [expect.objectContaining({ outcome: 'spoken', output: 'carplay' })],
      ]);
    });

    it('says so during a call, also when the call starts mid-line', () => {
      const native = fakeNative({ ios: true });
      const app = load(native);
      const midLine = jest.fn();
      app.testVoice(midLine);
      const [id] = native.module.speak!.mock.calls[0]!;
      native.setCall(true);
      native.end({ id, outcome: 'blocked' });
      expect(midLine).toHaveBeenCalledWith({ outcome: 'call' });

      const during = jest.fn();
      app.testVoice(during);
      expect(during).toHaveBeenCalledWith({ outcome: 'call' });
      expect(native.module.speak).toHaveBeenCalledTimes(1);
    });

    it('never stays waiting when the line is dropped before its turn', () => {
      const native = fakeNative({ ios: true });
      const app = load(native);
      const report = jest.fn();
      app.voice.say(line('busy'));
      app.testVoice(report);
      app.voice.silence();
      jest.advanceTimersByTime(25_000);
      expect(report).toHaveBeenCalledWith({ outcome: 'stopped' });
    });
  });
});
