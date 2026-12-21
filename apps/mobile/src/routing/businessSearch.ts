import { haversineMeters, roundForPrivacy, type LatLng, type Place } from '@sightroute/core';

import type { RelayClient } from '../api/relay';
import { getLanguage } from '../i18n/language';
import { withNameMatches } from './nameMatches';

/**
 * Business search (relay `/v1/business`): businesses by name from Sightroute's own Overture
 * index, shown with the address results like a navigation app's search.
 *
 * - While typing, each debounced query asks for businesses beside the address suggestions, with no
 *   fallback: the relay answers from its own index only.
 * - Once typing pauses ({@link NAME_SEARCH_PAUSE_MS} in `nameMatches.ts`), or on the search key, a
 *   thin answer (fewer than {@link FALLBACK_BELOW} businesses) is asked again with `fallback=1`,
 *   which lets the relay add TomTom results.
 * - A relay without the endpoint (older, or deployed without the index) answers 404; then search
 *   falls back to the place-name lookup it used before (`withNameMatches`).
 *
 * Answers are kept in memory for this app session like other searches, except any answer holding a
 * TomTom place, which is never kept: TomTom's terms don't allow storing its results.
 */

/** With fewer businesses than this, the paused or submitted query may ask the fallback. */
export const FALLBACK_BELOW = 3;

/** Two results with the same name this close together are the same place. */
const SAME_PLACE_METERS = 150;

export type BusinessClient = Partial<Pick<RelayClient, 'businesses' | 'placesByName'>>;

/** Whether a place came from business search (it carries its source). */
export function isBusinessResult(place: Place): boolean {
  return place.source !== undefined;
}

/** Whether any result came from TomTom, which needs its credit shown. */
export function hasTomtom(places: readonly Place[]): boolean {
  return places.some((p) => p.source === 'tomtom');
}

/** Whether any result came from the Overture index, which needs its credit shown. */
export function hasOverture(places: readonly Place[]): boolean {
  return places.some((p) => p.source === 'overture');
}

/** Text that starts with a digit is most likely a street address ("221 Main St"). */
export function looksLikeAddress(query: string): boolean {
  return /^\d/.test(query.trim());
}

function samePlace(a: Place, b: Place): boolean {
  if (a.id === b.id) return true;
  return (
    a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
    haversineMeters(a, b) <= SAME_PLACE_METERS
  );
}

/**
 * Businesses and address results in one list, without repeats. Businesses come first when the text
 * looks like a name; address results first when it looks like an address. Either way, an address
 * result whose name is exactly the text (a town called what was typed) stays on top.
 */
export function mergeBusinessResults(
  query: string,
  businesses: readonly Place[],
  found: readonly Place[],
): Place[] {
  const q = query.trim().toLowerCase();
  const exact = found.filter((p) => p.name.trim().toLowerCase() === q);
  const rest = found.filter((p) => !exact.includes(p));
  const ordered = looksLikeAddress(query)
    ? [...exact, ...rest, ...businesses]
    : [...exact, ...businesses, ...rest];
  const out: Place[] = [];
  for (const place of ordered) {
    if (!out.some((kept) => samePlace(kept, place))) out.push(place);
  }
  return out;
}

function validPoint(p: LatLng | undefined): p is LatLng {
  return p !== undefined && Number.isFinite(p.lat) && Number.isFinite(p.lon);
}

/** Answers kept for this session, per client: never written to disk, never TomTom ones. */
export const BUSINESS_CACHE_SIZE = 30;
export const BUSINESS_CACHE_TTL_MS = 10 * 60_000;
const caches = new WeakMap<object, Map<string, { at: number; places: Place[] }>>();
/** Clients whose relay answered 404: no business search for the rest of the session. */
const unsupported = new WeakSet<object>();

/** Forgets what this session learned about a client (tests). */
export function forgetBusinessSearch(client: object): void {
  caches.delete(client);
  unsupported.delete(client);
}

/**
 * Businesses named `query` near `near`. null when business search isn't available: no location,
 * a client without it, or a relay without the endpoint. A failure gives no businesses rather than
 * an error, so the address search still shows. An abort is rethrown.
 */
export async function findBusinesses(
  query: string,
  near: LatLng | undefined,
  {
    client,
    fallback = false,
    signal,
  }: { client: BusinessClient; fallback?: boolean; signal?: AbortSignal },
): Promise<Place[] | null> {
  if (!validPoint(near) || !client.businesses || unsupported.has(client)) return null;
  let cache = caches.get(client);
  if (!cache) {
    cache = new Map();
    caches.set(client, cache);
  }
  const bias = roundForPrivacy(near, 2);
  const key = `${fallback ? 'fallback' : 'index'}|${getLanguage()}|${bias.lat},${bias.lon}|${query.trim().toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at <= BUSINESS_CACHE_TTL_MS) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.places;
  }
  cache.delete(key);
  let places: Place[] | null;
  try {
    places = await client.businesses(query.trim(), near, { fallback }, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    return [];
  }
  if (places === null) {
    unsupported.add(client);
    return null;
  }
  if (!signal?.aborted && !hasTomtom(places)) {
    cache.set(key, { at: Date.now(), places });
    while (cache.size > BUSINESS_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  }
  return places;
}

/**
 * The follow-up once typing pauses, or for a full search: when the results hold fewer than
 * {@link FALLBACK_BELOW} businesses, asks again allowing the fallback (unless `fallback` is false)
 * and merges what comes back. If there is still no business at all, or the relay has no business
 * search, the place-name lookup runs as before (`withNameMatches`).
 */
export async function withBusinessFallback(
  query: string,
  found: Place[],
  {
    near,
    client,
    signal,
    fallback = true,
  }: { near?: LatLng; client: BusinessClient; signal?: AbortSignal; fallback?: boolean },
): Promise<Place[]> {
  let results = found;
  if (client.businesses && !unsupported.has(client) && validPoint(near)) {
    if (results.filter(isBusinessResult).length >= FALLBACK_BELOW) return results;
    // A street address that already found something doesn't need a business fallback.
    if (looksLikeAddress(query) && results.length > 0) return results;
    if (fallback) {
      const more = await findBusinesses(query, near, { client, fallback: true, signal });
      if (more !== null && more.length > 0) results = mergeBusinessResults(query, more, results);
    }
  }
  return withNameMatches(query, results, { near, client, signal });
}
