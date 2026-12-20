import { SPEECH_LANGUAGES, type Language } from '../i18n/language';

/** What a phone's voice list says about a voice. Only the language matters here. */
export interface VoiceInfo {
  language: string;
}

/** `es_MX`, `es-mx` and `es-MX` are one tag. */
function normalize(tag: string): string {
  return tag.replace(/_/g, '-').toLowerCase();
}

/**
 * The language tag to speak a line in. English is always `en-US`. Spanish is the first of `es-US`,
 * `es-MX` and `es` that the phone has a voice for (`es` meaning any Spanish voice, whose own tag,
 * such as `es-ES`, is used). With no voice list (it failed, or is empty) or no Spanish voice,
 * `es-US`: the phone's text-to-speech then does the best it can.
 */
export function pickSpeechLanguage(
  language: Language,
  voices: readonly VoiceInfo[] | undefined,
): string {
  const preferred = SPEECH_LANGUAGES[language];
  const first = preferred[0] ?? 'en-US';
  if (!voices || voices.length === 0) return first;
  const tags = voices.map((v) => v.language).filter((t): t is string => typeof t === 'string');
  for (const want of preferred) {
    const wanted = normalize(want);
    const exact = tags.find((t) => normalize(t) === wanted);
    if (exact) return exact.replace(/_/g, '-');
    // A bare language ("es") matches any voice of that language.
    if (!wanted.includes('-')) {
      const any = tags.find((t) => normalize(t).split('-')[0] === wanted);
      if (any) return any.replace(/_/g, '-');
    }
  }
  return first;
}
