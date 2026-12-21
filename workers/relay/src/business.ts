/**
 * `GET /v1/business`: businesses whose name matches the search text, near the user.
 *
 * Answered from Sightroute's own copy of Overture Maps Places in R2 (`placesIndex.ts`, built by
 * tools/places), so no third party sees these searches. When that finds too little
 * (`needsFallback`) and the app allowed it (`fallback=1`), TomTom is asked as well (`tomtom.ts`)
 * and the two are merged, ranked the same way, with duplicates (same name within
 * {@link DUPLICATE_METERS}) dropped in favour of the Overture one.
 *
 * Without the `PLACES` binding the endpoint does not exist (404, as before it was added), so a
 * relay deployed without the bucket behaves exactly as it did.
 *
 * Every feature carries `source`: `overture` or `tomtom`, so the app can show the right credit.
 */

import { distanceMeters, expandId, normalizeName, queryTokens } from './placesFormat';
import {
  MAX_RESULTS,
  needsFallback,
  rank,
  searchIndex,
  textScore,
  type IndexBucket,
  type IndexHit,
} from './placesIndex';
import { businessParams } from './sanitize';
import { searchTomtom, type TomtomConfig, type TomtomPlace } from './tomtom';

export interface BusinessConfig extends TomtomConfig {
  /** R2 bucket with the Overture index (wrangler.toml `[[r2_buckets]]`). No endpoint without it. */
  PLACES?: IndexBucket;
  /** Key prefix of the index in the bucket. Default {@link DEFAULT_PREFIX}. */
  PLACES_PREFIX?: string;
}

export const DEFAULT_PREFIX = 'v1/';
/** Two answers with the same name this close are one place. */
export const DUPLICATE_METERS = 150;
/** TomTom gives no confidence; rank its places as a middling Overture one. */
const TOMTOM_CONFIDENCE = 0.5;
/**
 * TomTom matches spelling mistakes the index does not ("starbuks"), so its places count as at least
 * a weak name match rather than being dropped.
 */
const TOMTOM_MIN_TEXT = 0.4;

type Json = Record<string, unknown>;

export type BusinessResult =
  { kind: 'ok'; body: string } | { kind: 'unavailable' } | { kind: 'no_index' };

interface Ranked {
  feature: Json;
  norm: string;
  lat: number;
  lon: number;
  score: number;
}

function joinParts(parts: (string | undefined)[]): string {
  return parts.filter((p) => p && p.trim() !== '').join(', ');
}

/** "123 Main St, Springfield, IL 62701", from whichever parts the record has. */
function overtureAddress(hit: IndexHit): string {
  const r = hit.record;
  const stateZip = [r.state, r.postcode].filter(Boolean).join(' ');
  return joinParts([r.street, r.city, stateZip]);
}

function point(lat: number, lon: number): Json {
  return { type: 'Point', coordinates: [lon, lat] };
}

function overtureFeature(hit: IndexHit): Ranked {
  const r = hit.record;
  const address = overtureAddress(hit);
  const properties: Json = {
    gid: `overture:${expandId(r.id)}`,
    source: 'overture',
    layer: 'venue',
    name: r.name,
    label: joinParts([r.name, address]),
  };
  if (address) properties.address = address;
  if (r.category) properties.category = [r.category];
  if (r.phone) properties.phone = r.phone;
  if (r.website) properties.website = r.website;
  return {
    feature: { type: 'Feature', geometry: point(r.lat, r.lon), properties },
    norm: r.norm,
    lat: r.lat,
    lon: r.lon,
    score: hit.score,
  };
}

function tomtomFeature(place: TomtomPlace, tokens: string[], lat: number, lon: number): Ranked {
  const norm = normalizeName(place.name);
  const text = Math.max(textScore(tokens, norm), TOMTOM_MIN_TEXT);
  const properties: Json = {
    gid: `tomtom:${place.id}`,
    source: 'tomtom',
    layer: 'venue',
    name: place.name,
    label: joinParts([place.name, place.address]),
  };
  if (place.address) properties.address = place.address;
  if (place.category) properties.category = [place.category];
  if (place.phone) properties.phone = place.phone;
  if (place.website) properties.website = place.website;
  const distance = distanceMeters(lat, lon, place.lat, place.lon);
  return {
    feature: { type: 'Feature', geometry: point(place.lat, place.lon), properties },
    norm,
    lat: place.lat,
    lon: place.lon,
    score: rank(text, distance, TOMTOM_CONFIDENCE),
  };
}

/** Overture first, then TomTom places that are not already there, best first. */
export function mergeBusinesses(overture: Ranked[], tomtom: Ranked[]): Ranked[] {
  const kept = [...overture];
  for (const t of tomtom) {
    const dup = kept.some(
      (k) => k.norm === t.norm && distanceMeters(k.lat, k.lon, t.lat, t.lon) <= DUPLICATE_METERS,
    );
    if (!dup) kept.push(t);
  }
  return kept.sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS);
}

/** The shortest word that makes a query worth a TomTom request. */
export const MIN_FALLBACK_WORD_LETTERS = 3;

/**
 * Whether `text` is worth asking TomTom about: at least one search word (`queryTokens`) with
 * {@link MIN_FALLBACK_WORD_LETTERS} or more letters. One- and two-letter fragments and strings of
 * digits or symbols are left to the index alone, since each TomTom request spends the daily quota.
 */
export function fallbackWorthAsking(text: string): boolean {
  return queryTokens(text).some(
    (w) => (w.match(/\p{L}/gu)?.length ?? 0) >= MIN_FALLBACK_WORD_LETTERS,
  );
}

export interface BusinessOptions {
  /**
   * Asked right before TomTom would be called; false skips TomTom (the index answer stands). The
   * relay counts the request against the client's costly limit here.
   */
  allowFallback?: () => Promise<boolean>;
  now?: number;
}

/**
 * The business search answer for raw client parameters. Throws `InputError` for bad input.
 * `unavailable` only when the index could not be read and TomTom gave nothing either.
 */
export async function searchBusinesses(
  env: BusinessConfig,
  query: URLSearchParams,
  options: BusinessOptions = {},
): Promise<BusinessResult> {
  const now = options.now ?? Date.now();
  const checked = businessParams(query);
  const bucket = env.PLACES;
  if (!bucket) return { kind: 'no_index' };
  const text = checked.get('text') ?? '';
  const lat = Number(checked.get('lat'));
  const lon = Number(checked.get('lon'));

  let hits: IndexHit[] | null;
  try {
    hits = await searchIndex(bucket, env.PLACES_PREFIX ?? DEFAULT_PREFIX, text, lat, lon, now);
  } catch {
    hits = null;
  }

  let tomtom: TomtomPlace[] | null = null;
  if (
    checked.get('fallback') === '1' &&
    (hits === null || needsFallback(hits)) &&
    fallbackWorthAsking(text) &&
    env.TOMTOM_API_KEY &&
    (await (options.allowFallback?.() ?? Promise.resolve(true)))
  ) {
    tomtom = await searchTomtom(env, checked, now);
  }
  if (hits === null && tomtom === null) return { kind: 'unavailable' };

  const tokens = queryTokens(text);
  const merged = mergeBusinesses(
    (hits ?? []).map(overtureFeature),
    (tomtom ?? []).map((p) => tomtomFeature(p, tokens, lat, lon)),
  );
  return {
    kind: 'ok',
    body: JSON.stringify({ type: 'FeatureCollection', features: merged.map((m) => m.feature) }),
  };
}
