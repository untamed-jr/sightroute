import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { setLanguagePreference } from '../src/i18n/language';
import { pickSpeechLanguage } from '../src/nav/speechLanguage';
import { currentSpeechLanguage, expoSpeechDriver, prepareSpeechLanguage } from '../src/nav/voice';

const mockSpeak = jest.fn();
jest.mock('expo-speech', () => ({
  speak: (...args: unknown[]) => mockSpeak(...args),
  stop: jest.fn(async () => undefined),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [] }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const voices = (...languages: string[]) => languages.map((language) => ({ language }));

describe('which voice speaks', () => {
  it('speaks English in en-US, whatever voices there are', () => {
    expect(pickSpeechLanguage('en', voices('es-MX'))).toBe('en-US');
    expect(pickSpeechLanguage('en', undefined)).toBe('en-US');
  });

  it('prefers es-US, then es-MX, then any Spanish voice', () => {
    expect(pickSpeechLanguage('es', voices('en-US', 'es-MX', 'es-US'))).toBe('es-US');
    expect(pickSpeechLanguage('es', voices('en-US', 'es-ES', 'es-MX'))).toBe('es-MX');
    expect(pickSpeechLanguage('es', voices('en-US', 'es-ES'))).toBe('es-ES');
    expect(pickSpeechLanguage('es', voices('en-US', 'es-419'))).toBe('es-419');
  });

  it('reads Android’s es_MX like es-MX', () => {
    expect(pickSpeechLanguage('es', voices('es_MX', 'en_US'))).toBe('es-MX');
  });

  it('asks for es-US when the phone has no Spanish voice or no list, so the system does its best', () => {
    expect(pickSpeechLanguage('es', voices('en-US', 'fr-FR'))).toBe('es-US');
    expect(pickSpeechLanguage('es', [])).toBe('es-US');
    expect(pickSpeechLanguage('es', undefined)).toBe('es-US');
  });
});

describe('the speech driver', () => {
  it('speaks English as en-US, as it always has', () => {
    setLanguagePreference('en');
    mockSpeak.mockClear();
    expoSpeechDriver.speak('Turn right.', () => undefined);
    expect(mockSpeak.mock.calls[0]?.[1]).toMatchObject({ language: 'en-US' });
  });

  it('never reads the voice list on iOS, where it can hold up the app for minutes', () => {
    const list = jest.mocked(Speech.getAvailableVoicesAsync);
    list.mockClear();
    setLanguagePreference('en');
    setLanguagePreference('es');
    expect(list).not.toHaveBeenCalled();
    mockSpeak.mockClear();
    expoSpeechDriver.speak('Gira a la derecha.', () => undefined);
    expect(mockSpeak.mock.calls[0]?.[1]).toMatchObject({ language: 'es-MX' });
  });
});

describe('the speech driver on Android', () => {
  let os: ReturnType<typeof jest.replaceProperty>;
  beforeEach(() => {
    os = jest.replaceProperty(Platform, 'OS', 'android');
  });
  afterEach(() => {
    os.restore();
  });

  it('reads the voice list when Spanish becomes the language', () => {
    const list = jest.mocked(Speech.getAvailableVoicesAsync);
    setLanguagePreference('en');
    list.mockClear();
    setLanguagePreference('es');
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('speaks Spanish in the voice found for it, and es-US before the list has been read', async () => {
    setLanguagePreference('es');
    expect(currentSpeechLanguage()).toBe('es-US');
    expect(await prepareSpeechLanguage('es', async () => voices('es-MX', 'en-US'))).toBe('es-MX');
    mockSpeak.mockClear();
    expoSpeechDriver.speak('Gira a la derecha.', () => undefined);
    expect(mockSpeak.mock.calls[0]?.[1]).toMatchObject({ language: 'es-MX' });
  });

  it('survives a voice list that cannot be read', async () => {
    setLanguagePreference('es');
    const failing = async () => {
      throw new Error('no voices');
    };
    expect(await prepareSpeechLanguage('es', failing)).toBe('es-US');
  });
});
