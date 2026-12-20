import type { Units } from './types';

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

function clean(meters: number): number {
  return Number.isFinite(meters) && meters > 0 ? meters : 0;
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** Short on-screen distance: "500 ft", "0.3 mi", "12 mi", "300 m", "1.2 km". */
export function formatDistance(meters: number, units: Units): string {
  const m = clean(meters);
  if (units === 'imperial') {
    const miles = m / METERS_PER_MILE;
    if (miles < 0.1) return `${roundTo(m * FEET_PER_METER, 50)} ft`;
    const tenths = Math.round(miles * 10) / 10;
    return tenths < 10 ? `${tenths.toFixed(1)} mi` : `${Math.round(miles)} mi`;
  }
  const rounded = roundTo(m, 10);
  if (rounded < 1000) return `${rounded} m`;
  const km = m / 1000;
  const tenths = Math.round(km * 10) / 10;
  return tenths < 10 ? `${tenths.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** Trip duration: "<1 min", "12 min", "1 h 5 min", "2 h". */
export function formatDuration(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  if (s < 60) return '<1 min';
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Languages the app can speak. */
export type SpokenLanguage = 'en' | 'es';

/**
 * Distance phrased for text-to-speech: "500 feet", "a quarter mile", "2.5 miles", "300 meters".
 * In Spanish: "500 pies", "un cuarto de milla", "una milla", "2.5 millas", "300 metros",
 * "un kilómetro" (decimal point, as in US Spanish; exactly one in words, so no voice says "uno").
 * English unless `language` is `'es'`. Only for speech: shown distances use `formatDistance`.
 */
export function spokenDistance(
  meters: number,
  units: Units,
  language: SpokenLanguage = 'en',
): string {
  const es = language === 'es';
  const m = clean(meters);
  if (units === 'imperial') {
    const feet = m * FEET_PER_METER;
    if (feet < 1000) {
      return `${Math.max(50, roundTo(feet, feet < 200 ? 50 : 100))} ${es ? 'pies' : 'feet'}`;
    }
    const miles = m / METERS_PER_MILE;
    const quarters = Math.round(miles * 4) / 4;
    if (quarters <= 0.25) return es ? 'un cuarto de milla' : 'a quarter mile';
    if (quarters === 0.5) return es ? 'media milla' : 'half a mile';
    if (quarters === 0.75) return es ? 'tres cuartos de milla' : 'three quarters of a mile';
    const [one, many] = es ? ['milla', 'millas'] : ['mile', 'miles'];
    const n = miles < 10 ? Math.max(1, roundTo(miles, 0.5)) : Math.round(miles);
    // Spoken Spanish says exactly one as a word: a voice may read "1 milla" as "uno milla".
    if (es && n === 1) return 'una milla';
    return plural(n, one, many);
  }
  const rounded = Math.max(10, roundTo(m, m < 100 ? 10 : 50));
  if (rounded < 1000) return `${rounded} ${es ? 'metros' : 'meters'}`;
  const km = m / 1000;
  const [one, many] = es ? ['kilómetro', 'kilómetros'] : ['kilometer', 'kilometers'];
  const n = km < 10 ? Math.max(1, roundTo(km, 0.5)) : Math.round(km);
  if (es && n === 1) return 'un kilómetro';
  return plural(n, one, many);
}
