/**
 * Business search fallback: TomTom Search API, POI Search. Used only by `/v1/business`, only when
 * the app allows it for a query (`fallback=1`, sent once typing pauses or on submit, never per
 * keystroke), only when the self-hosted Overture index found too little (`needsFallback`), and only
 * with `TOMTOM_API_KEY` set. Without the key there is no fallback.
 *
 * NOT VERIFIED against TomTom's current documentation or terms (docs.tomtom.com could not be read
 * when this was written): the URL, parameters, answer shape, error statuses and the free tier of
 * 2,500 requests a day are from memory. Check them, and get TomTom's written confirmation that this
 * use is allowed, before launch (docs/business-search.md).
 *
 * What TomTom gets: the search text and the point the relay already rounded to 0.01° (about 1 km),
 * from the relay, never the user's IP or any header of theirs. Answers are never cached, by the
 * relay or (through `cache-control: no-store`) by anyone else, and never stored or fed into the
 * index.
 *
 * Limits, per Worker isolate (like the LocationIQ ones in `failover.ts`, a best effort; several
 * isolates each count their own): {@link TOMTOM_DAILY_CAP} a UTC day, {@link TOMTOM_PER_SECOND}
 * a second. After a 403 (over quota or a refused key) TomTom is left alone until midnight UTC;
 * after a 429, a 5xx or a timeout, for {@link TOMTOM_COOL_OFF_MS}.
 */

import { nextMidnightUtc, WindowLimiter } from './failover';
import { requestUpstream } from './upstream';

export const TOMTOM_BASE = 'https://api.tomtom.com/search/2/poiSearch';

/** Below the free tier's 2,500 a day, leaving room for a second busy isolate. */
export const TOMTOM_DAILY_CAP = 2_000;
export const TOMTOM_PER_SECOND = 5;
export const TOMTOM_COOL_OFF_MS = 60_000;
/** The relay asks TomTom after its own index, so TomTom gets less of the app's 15 s. */
export const TOMTOM_TIMEOUT_MS = 5_000;
/** Same reach as the Geoapify place-name search. */
export const TOMTOM_RADIUS_METERS = 50_000;
export const TOMTOM_LIMIT = 10;

export interface TomtomConfig {
  /** TomTom Search API key. Secret; no business-search fallback without it. */
  TOMTOM_API_KEY?: string;
}

let day = 0;
let usedToday = 0;
let restUntil = 0;
const perSecond = new WindowLimiter(TOMTOM_PER_SECOND, 1_000);

function utcDay(now: number): number {
  return Math.floor(now / 86_400_000);
}

/** Counts one TomTom request, or refuses (counting nothing) when resting or over a limit. */
export function takeTomtom(now = Date.now()): boolean {
  if (now < restUntil) return false;
  if (utcDay(now) !== day) {
    day = utcDay(now);
    usedToday = 0;
  }
  if (usedToday >= TOMTOM_DAILY_CAP || !perSecond.allows(now)) return false;
  usedToday++;
  perSecond.record(now);
  return true;
}

/** Remembers a failed TomTom answer (see the module comment). */
export function noteTomtomFailure(status: number | 'failed', now = Date.now()): void {
  const until = status === 403 ? nextMidnightUtc(now) : now + TOMTOM_COOL_OFF_MS;
  restUntil = Math.max(restUntil, until);
}

export function resetTomtomState(): void {
  day = 0;
  usedToday = 0;
  restUntil = 0;
  perSecond.reset();
}

/**
 * The search text as it goes into TomTom's URL path: characters that could mean something in a
 * path or URL (`/`, `\`, `?`, `#`, `%`, `.`) and control characters become spaces, so the text
 * can only ever be one path segment, whatever TomTom's front end decodes. Empty when nothing is
 * left.
 */
export function tomtomQueryText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[/\\?#%.\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * The POI Search URL for a checked business query (`businessParams`): the text in the path, the
 * rounded point, US only, and the result language. null when the text is empty once filtered
 * ({@link tomtomQueryText}).
 */
export function tomtomUrl(key: string, checked: URLSearchParams): URL | null {
  const text = tomtomQueryText(checked.get('text') ?? '');
  if (text === '') return null;
  const url = new URL(`${TOMTOM_BASE}/${encodeURIComponent(text)}.json`);
  url.searchParams.set('key', key);
  url.searchParams.set('countrySet', 'US');
  url.searchParams.set('lat', checked.get('lat') ?? '');
  url.searchParams.set('lon', checked.get('lon') ?? '');
  url.searchParams.set('radius', String(TOMTOM_RADIUS_METERS));
  url.searchParams.set('limit', String(TOMTOM_LIMIT));
  url.searchParams.set('language', checked.get('lang') === 'es' ? 'es-ES' : 'en-US');
  return url;
}

/** A TomTom place, already reduced to what the app shows. */
export interface TomtomPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  category?: string;
  address?: string;
  phone?: string;
  website?: string;
}

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** The US places in a POI Search answer, or null when the answer is not one. */
export function parseTomtom(body: string): TomtomPlace[] | null {
  let data: unknown;
  try {
    data = JSON.parse(body) as unknown;
  } catch {
    return null;
  }
  if (!isObject(data) || !Array.isArray(data.results)) return null;
  const out: TomtomPlace[] = [];
  for (const r of data.results) {
    if (!isObject(r) || !isObject(r.poi) || !isObject(r.position)) continue;
    const address = isObject(r.address) ? r.address : {};
    if (text(address.countryCode)?.toUpperCase() !== 'US') continue;
    const { lat, lon } = r.position;
    const name = text(r.poi.name);
    const id = text(r.id);
    if (!name || !id || !isFiniteNumber(lat) || !isFiniteNumber(lon)) continue;
    const place: TomtomPlace = { id, name, lat, lon };
    const categories = Array.isArray(r.poi.categories) ? r.poi.categories : [];
    const category = text(categories[0]);
    if (category) place.category = category;
    const freeform = text(address.freeformAddress);
    if (freeform) place.address = freeform;
    const phone = text(r.poi.phone);
    if (phone) place.phone = phone;
    const website = text(r.poi.url);
    if (website) place.website = website;
    out.push(place);
  }
  return out;
}

/**
 * Asks TomTom, within the limits. null: not asked (no key, resting, over a limit) or no usable
 * answer.
 */
export async function searchTomtom(
  cfg: TomtomConfig,
  checked: URLSearchParams,
  now = Date.now(),
): Promise<TomtomPlace[] | null> {
  const key = cfg.TOMTOM_API_KEY;
  if (!key) return null;
  const url = tomtomUrl(key, checked);
  if (!url || !takeTomtom(now)) return null;
  const raw = await requestUpstream(url, undefined, {
    timeoutMs: TOMTOM_TIMEOUT_MS,
  });
  if (raw.kind === 'failed') {
    noteTomtomFailure('failed', now);
    return null;
  }
  if (raw.status < 200 || raw.status >= 300) {
    if (raw.status === 403 || raw.status === 429 || raw.status >= 500) {
      noteTomtomFailure(raw.status, now);
    }
    return null;
  }
  return parseTomtom(raw.text);
}
