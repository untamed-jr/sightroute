import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { getLocales } from 'expo-localization';

import {
  getLanguage,
  languageFromLocales,
  refreshLanguage,
  resolveLanguage,
  setLanguagePreference,
  subscribeLanguage,
} from '../src/i18n/language';
import { localize } from '../src/i18n/localize';
import { navStrings } from '../src/i18n/nav';
import { routingStrings } from '../src/i18n/routing';
import { spokenDistance } from '../src/i18n/spoken';
import { useSettings } from '../src/state/settings';
import { cameraVoiceLine } from '../src/nav/voice';

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => undefined),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const locales = getLocales as unknown as jest.Mock;
const tag = (languageCode: string) => ({ languageCode });

afterEach(() => {
  locales.mockReset();
  useSettings.getState().resetAll();
  setLanguagePreference('system');
});

describe('which language the phone means', () => {
  it('is Spanish for a Spanish phone, in any region', () => {
    expect(languageFromLocales([tag('es')])).toBe('es');
    expect(languageFromLocales([{ languageCode: 'ES' }])).toBe('es');
  });

  it('is English for English, for nothing, and for any language the app is not written in', () => {
    expect(languageFromLocales([tag('en')])).toBe('en');
    expect(languageFromLocales([])).toBe('en');
    expect(languageFromLocales([tag('fr')])).toBe('en');
    expect(languageFromLocales([{ languageCode: null }, {}])).toBe('en');
  });

  it('takes the first preferred language the app is written in', () => {
    expect(languageFromLocales([tag('fr'), tag('es'), tag('en')])).toBe('es');
    expect(languageFromLocales([tag('de'), tag('en'), tag('es')])).toBe('en');
  });

  it('follows the phone for System and ignores it for an explicit choice', () => {
    expect(resolveLanguage('system', [tag('es')])).toBe('es');
    expect(resolveLanguage('en', [tag('es')])).toBe('en');
    expect(resolveLanguage('es', [tag('en')])).toBe('es');
  });
});

describe('the language in use', () => {
  it('follows the Settings choice, and tells whoever is listening', () => {
    locales.mockReturnValue([tag('en')]);
    const seen: string[] = [];
    const stop = subscribeLanguage(() => seen.push(getLanguage()));
    useSettings.getState().set({ language: 'es' });
    expect(getLanguage()).toBe('es');
    useSettings.getState().set({ language: 'system' });
    expect(getLanguage()).toBe('en');
    stop();
    useSettings.getState().set({ language: 'es' });
    expect(seen).toEqual(['es', 'en']);
  });

  it('System follows the phone, and again after the app comes back', () => {
    locales.mockReturnValue([tag('es')]);
    setLanguagePreference('system');
    expect(getLanguage()).toBe('es');
    locales.mockReturnValue([tag('en')]);
    expect(getLanguage()).toBe('es');
    refreshLanguage();
    expect(getLanguage()).toBe('en');
  });

  it('falls back to English when the phone cannot say', () => {
    locales.mockImplementation(() => {
      throw new Error('no native module');
    });
    setLanguagePreference('system');
    expect(getLanguage()).toBe('en');
  });

  it('is English until told otherwise, so every existing screen and test reads English', () => {
    expect(navStrings.cameraNames.alpr).toBe('License plate camera');
  });
});

describe('localize', () => {
  const en = { a: 'one', nested: { b: 'two', list: ['x', 'y'] }, f: (n: number) => `n${n}` };
  const es = { a: 'uno', nested: { b: 'dos', list: ['w', 'z'] }, f: (n: number) => `n.${n}` };

  it('reads the language in use each time, including through a reference kept from before', () => {
    const t = localize(en, es);
    const nested = t.nested;
    expect([t.a, nested.b, t.nested.list, t.f(1)]).toEqual(['one', 'two', ['x', 'y'], 'n1']);
    setLanguagePreference('es');
    expect([t.a, nested.b, t.nested.list, t.f(1)]).toEqual(['uno', 'dos', ['w', 'z'], 'n.1']);
  });

  it('can be listed, spread and compared like the plain object', () => {
    const t = localize(en, es);
    setLanguagePreference('es');
    expect(Object.keys(t)).toEqual(['a', 'nested', 'f']);
    expect({ ...t.nested }).toEqual({ b: 'dos', list: ['w', 'z'] });
    expect(t.nested).toEqual({ b: 'dos', list: ['w', 'z'] });
    expect('a' in t).toBe(true);
    expect('missing' in t).toBe(false);
  });
});

describe('what the driver hears and reads in Spanish', () => {
  it('speaks camera alerts and distances in Spanish, and in English again after', () => {
    expect(cameraVoiceLine('alpr', 152, 'imperial')).toBe('License plate camera ahead, 500 feet');
    setLanguagePreference('es');
    expect(cameraVoiceLine('alpr', 152, 'imperial')).toBe('Cámara de placas adelante, a 500 pies');
    expect(cameraVoiceLine('speed', 800, 'imperial')).toBe(
      'Cámara de velocidad adelante, a media milla',
    );
    expect(cameraVoiceLine('red_light', 300, 'metric')).toBe(
      'Cámara de semáforo en rojo adelante, a 300 metros',
    );
    expect(spokenDistance(1609, 'imperial')).toBe('una milla');
    setLanguagePreference('en');
    expect(spokenDistance(1609, 'imperial')).toBe('1 mile');
  });

  it('keeps "Privacy route" a feature name: Ruta privada, everywhere', () => {
    setLanguagePreference('es');
    expect(routingStrings.route.privacyRoute).toBe('Ruta privada');
    expect(routingStrings.route.recommendedPrivacy).toBe('Ruta privada');
  });

  it('counts with a decimal point and a comma for thousands, as US Spanish does', () => {
    setLanguagePreference('es');
    expect(routingStrings.route.cameras(1)).toBe('1 cámara');
    expect(Intl.NumberFormat('es-US').format(1234.5)).toBe('1,234.5');
  });
});
