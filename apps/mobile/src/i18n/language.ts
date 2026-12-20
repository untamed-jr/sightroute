import { getLocales } from 'expo-localization';
import { useSyncExternalStore } from 'react';

/** The languages the app is written in. */
export type Language = 'en' | 'es';
/** The Settings choice: follow the phone, or one language. */
export type LanguagePreference = 'system' | Language;

export const LANGUAGES: readonly Language[] = ['en', 'es'];
export const LANGUAGE_PREFERENCES: readonly LanguagePreference[] = ['system', 'en', 'es'];

/** Tag of each language for number and time formatting. `es-US`: decimal point, 12-hour clock. */
export const FORMAT_LOCALE: Record<Language, string> = { en: 'en-US', es: 'es-US' };
/** Tag the router writes turn instructions in (the relay turns it into Geoapify's `lang`). */
export const ROUTING_LANGUAGE: Record<Language, string> = { en: 'en-US', es: 'es-US' };
/** Tags for text-to-speech, best first. The first one with a voice on the phone is used. */
export const SPEECH_LANGUAGES: Record<Language, readonly string[]> = {
  en: ['en-US'],
  es: ['es-US', 'es-MX', 'es'],
};

interface DeviceLocale {
  languageCode?: string | null;
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return LANGUAGE_PREFERENCES.includes(value as LanguagePreference);
}

/**
 * The phone's language, as far as the app has one: the first of its preferred languages that the
 * app is written in. Anything else (or nothing) is English.
 */
export function languageFromLocales(locales: readonly DeviceLocale[]): Language {
  for (const locale of locales) {
    const code = locale.languageCode?.toLowerCase();
    if (code === 'es' || code === 'en') return code;
  }
  return 'en';
}

/** The language a Settings choice means, given the phone's preferred languages. */
export function resolveLanguage(
  preference: LanguagePreference,
  locales: readonly DeviceLocale[],
): Language {
  return preference === 'system' ? languageFromLocales(locales) : preference;
}

function deviceLocales(): readonly DeviceLocale[] {
  try {
    const locales: unknown = getLocales();
    return Array.isArray(locales) ? (locales as DeviceLocale[]) : [];
  } catch {
    return [];
  }
}

let preference: LanguagePreference = 'system';
let active: Language = resolveLanguage(preference, deviceLocales());
const listeners = new Set<() => void>();

function update(next: Language): void {
  if (next === active) return;
  active = next;
  for (const listener of [...listeners]) listener();
}

/** The language in use now. A plain function, so voice, the location task and CarPlay can call it. */
export function getLanguage(): Language {
  return active;
}

/** Applies the Settings choice. Settings calls this whenever the stored choice changes. */
export function setLanguagePreference(next: LanguagePreference): void {
  preference = next;
  update(resolveLanguage(preference, deviceLocales()));
}

/** Reads the phone's language again, for "System" (the app came back from the background). */
export function refreshLanguage(): void {
  update(resolveLanguage(preference, deviceLocales()));
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders the component when the language changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
}

/** The locale tag for numbers and times in the language in use. */
export function formatLocale(): string {
  return FORMAT_LOCALE[active];
}
