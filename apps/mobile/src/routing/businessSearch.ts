import { haversineMeters, roundForPrivacy, type LatLng, type Place } from '@sightroute/core';

import type { RelayClient } from '../api/relay';
import { getLanguage } from '../i18n/language';
import { isArea, nearbyFirst, withNameMatches, words } from './nameMatches';

/**
 * Business search (relay `/v1/business`): businesses by name from Sightroute's own Overture
 * index, shown with the address results like a navigation app's search.
 *
 * - Each debounced query asks for businesses beside the address suggestions.
 * - Once typing pauses (`NAME_SEARCH_PAUSE_MS` in `nameMatches.ts`), or on the search key, a search
 *   that found no business at all looks the text up as a place name through Geoapify or LocationIQ
 *   (`withNameMatches`).
 * - A relay without the endpoint (older, or deployed without the index) answers 404; then only that
 *   place-name lookup finds businesses.
 *
 * Answers are kept in memory for this app session like other searches.
 */

/** Two results with the same name this close together are the same place. */
const SAME_PLACE_METERS = 150;

export type BusinessClient = Partial<Pick<RelayClient, 'businesses' | 'placesByName'>>;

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

/** Exact-name results farther apart than this are different places that share a common name. */
const SPREAD_METERS = 10_000;

/** Whether the text is (words of) the place's kind: "library", "pizza" for a pizza restaurant. */
function isOfKind(place: Place, typed: readonly string[]): boolean {
  const kind = words(place.category?.replace(/[._]/g, ' ') ?? '');
  return kind.length > 0 && typed.every((w) => kind.includes(w));
}

/**
 * Whether the text is a common name rather than one place's: a kind of place found nearby, or a
 * name that places far apart from each other have ("Target"). Then a place the address search
 * found with exactly that name is no likelier than the ones nearby.
 */
function isCommonName(
  typed: readonly string[],
  businesses: readonly Place[],
  exact: readonly Place[],
): boolean {
  return (
    businesses.some((p) => isOfKind(p, typed)) ||
    exact.some((a, i) => exact.slice(i + 1).some((b) => haversineMeters(a, b) > SPREAD_METERS))
  );
}

/**
 * Businesses and address results in one list, without repeats. Businesses come first when the text
 * looks like a name; address results first when it looks like an address. Either way, an address
 * result whose name is exactly the text (a town, a landmark) stays on top, unless the text is a
 * common name: then towns do and the rest follow the nearby businesses, those of the typed kind
 * first ("library" lists libraries before The Library Bar). With `near`, far-away places that only share the name go below the nearby ones (`nearbyFirst`).
 */
export function mergeBusinessResults(
  query: string,
  businesses: readonly Place[],
  found: readonly Place[],
  near?: LatLng,
): Place[] {
  const q = query.trim().toLowerCase();
  const typed = words(query);
  const named = found.filter((p) => p.name.trim().toLowerCase() === q);
  const common =
    near !== undefined && businesses.length > 0 && isCommonName(typed, businesses, named);
  const exact = common ? named.filter(isArea) : named;
  const rest = found.filter((p) => !exact.includes(p));
  const ordered = looksLikeAddress(query)
    ? [...exact, ...rest, ...businesses]
    : [
        ...exact,
        ...businesses.filter((p) => isOfKind(p, typed)),
        ...businesses.filter((p) => !isOfKind(p, typed)),
        ...rest,
      ];
  const out: Place[] = [];
  for (const place of ordered) {
    if (!out.some((kept) => samePlace(kept, place))) out.push(place);
  }
  return nearbyFirst(query, out, near);
}

function validPoint(p: LatLng | undefined): p is LatLng {
  return p !== undefined && Number.isFinite(p.lat) && Number.isFinite(p.lon);
}

/** Answers kept for this session, per client: never written to disk. */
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
  { client, signal }: { client: BusinessClient; signal?: AbortSignal },
): Promise<Place[] | null> {
  if (!validPoint(near) || !client.businesses || unsupported.has(client)) return null;
  let cache = caches.get(client);
  if (!cache) {
    cache = new Map();
    caches.set(client, cache);
  }
  const bias = roundForPrivacy(near, 2);
  const key = `${getLanguage()}|${bias.lat},${bias.lon}|${query.trim().toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at <= BUSINESS_CACHE_TTL_MS) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.places;
  }
  cache.delete(key);
  let places: Place[] | null;
  try {
    places = await client.businesses(query.trim(), near, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    return [];
  }
  if (places === null) {
    unsupported.add(client);
    return null;
  }
  if (!signal?.aborted) {
    cache.set(key, { at: Date.now(), places });
    while (cache.size > BUSINESS_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  }
  return places;
}

/**
 * The follow-up once typing pauses, or for a full search. When the results hold no business at
 * all, businesses are asked for again: the phone's position may have arrived after the first
 * request (which then couldn't ask), or that request failed. An answer already given comes from
 * the session cache. If there is still none, the text is looked up as a place name (`withNameMatches`: Geoapify, or LocationIQ when
 * Geoapify is busy).
 */
export async function withBusinessFallback(
  query: string,
  found: Place[],
  { near, client, signal }: { near?: LatLng; client: BusinessClient; signal?: AbortSignal },
): Promise<Place[]> {
  const searched = client.businesses && !unsupported.has(client) && validPoint(near);
  // A street address that already found something doesn't need a business fallback.
  if (searched && looksLikeAddress(query) && found.length > 0) return found;
  let results = found;
  if (searched && !found.some((p) => p.source !== undefined)) {
    const businesses = await findBusinesses(query, near, { client, signal });
    if (businesses && businesses.length > 0) {
      results = mergeBusinessResults(query, businesses, found, near);
    }
  }
  return withNameMatches(query, results, { near, client, signal });
}
