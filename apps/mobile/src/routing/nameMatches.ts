import { haversineMeters, roundForPrivacy, type LatLng, type Place } from '@sightroute/core';

import type { RelayClient } from '../api/relay';

/**
 * Once typing has paused for this long after the suggestions came back, and they hold no
 * business, the search screen also looks the text up as a place name. Longer than the 300 ms
 * search debounce, so it never runs per keystroke: each lookup costs a Geoapify credit.
 */
export const NAME_SEARCH_PAUSE_MS = 1000;

/** Two results with the same name this close together are the same place. */
const SAME_PLACE_METERS = 150;

/**
 * Top-level Geoapify categories of businesses and other places people look up by name: the same
 * list the relay's name search asks Places for (`GEOAPIFY_NAME_CATEGORIES`). Anything else
 * (addresses, streets, towns, `highway.*`, `populated_place`, `administrative`, `postal_code`,
 * `building.*`) is not a business, so it never stops the name lookup.
 */
const BUSINESS_TOP_LEVELS = new Set([
  'accommodation',
  'activity',
  'amenity',
  'catering',
  'childcare',
  'commercial',
  'education',
  'entertainment',
  'healthcare',
  'leisure',
  'office',
  'pet',
  'production',
  'religion',
  'rental',
  'service',
  'sport',
  'tourism',
]);

function isBusiness(place: Place): boolean {
  // Business search results (Overture) are businesses whatever their category.
  if (place.source !== undefined) return true;
  const category = place.category;
  if (!category) return false;
  // Pelias' venue layer (Geoapify's `amenity` results without a category) is a business too.
  return category === 'venue' || BUSINESS_TOP_LEVELS.has(category.split('.')[0]!);
}

/** Whether a search found any business, venue or other named place (not only addresses). */
export function hasBusiness(places: readonly Place[]): boolean {
  return places.some(isBusiness);
}

/**
 * Farther than this from the user, a place is "far away": beyond a metro area, and twice as far
 * as the business index looks.
 */
export const FAR_METERS = 80_000;

export function isFar(place: Place, near: LatLng): boolean {
  return haversineMeters(place, near) > FAR_METERS;
}

/** Lower-cased words without accents: "Café-Bar" is `cafe`, `bar`. */
export function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Towns, counties and states: people look these up from anywhere. */
const AREAS = new Set([
  'populated_place',
  'administrative',
  'locality',
  'localadmin',
  'borough',
  'county',
  'region',
  'country',
]);

export function isArea(place: Place): boolean {
  return place.source === undefined && AREAS.has(place.category?.split('.')[0] ?? '');
}

/**
 * Moves far-away places that merely share the typed name below the nearby ones: "library" in San
 * Francisco lists the libraries there before one called "Library" in another state. Nothing is
 * removed, and everything else keeps its order. Only results whose name holds every typed word
 * are compared, so these stay where the search put them:
 * - "Austin TX" or a full street address: the place's own name doesn't hold the whole text, or
 *   nothing nearby does;
 * - "Golden Gate Bridge" from New York: nothing nearby is called that;
 * - "Austin": a town or state gives way only to a nearby place with exactly that name, or when
 *   the text is a kind of place found nearby (there is a town called Library, too).
 *
 * Returns `places` itself when nothing moves.
 */
export function nearbyFirst(query: string, places: Place[], near: LatLng | undefined): Place[] {
  const typed = words(query);
  if (!validPoint(near) || typed.length === 0) return places;
  const named = places.map((p) => {
    const name = words(p.name);
    return typed.every((w) => name.some((n) => n.startsWith(w)));
  });
  const far = places.map((p) => isFar(p, near));
  const matches = places.filter((_, i) => named[i] && !far[i]);
  if (matches.length === 0) return places;
  const beatsAreas = matches.some((p) => {
    const kind = words(p.category?.replace(/[._]/g, ' ') ?? '');
    return words(p.name).join(' ') === typed.join(' ') || typed.every((w) => kind.includes(w));
  });
  const last = places.indexOf(matches[matches.length - 1]!);
  const moved = places.filter(
    (p, i) => i < last && named[i] && far[i] && (beatsAreas || !isArea(p)),
  );
  if (moved.length === 0) return places;
  return [
    ...places.slice(0, last + 1).filter((p) => !moved.includes(p)),
    ...moved,
    ...places.slice(last + 1),
  ];
}

function samePlace(a: Place, b: Place): boolean {
  if (a.id === b.id) return true;
  return (
    a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
    haversineMeters(a, b) <= SAME_PLACE_METERS
  );
}

/** Both lists as one, the first list's places first, without repeats. */
export function mergeNameMatches(first: readonly Place[], then: readonly Place[]): Place[] {
  const out: Place[] = [];
  for (const place of [...first, ...then]) {
    if (!out.some((kept) => samePlace(kept, place))) out.push(place);
  }
  return out;
}

/** Recent name lookups, in memory only, so the search key after a pause doesn't pay twice. */
const CACHE_SIZE = 20;
const cache = new Map<string, Place[]>();

function cacheKey(text: string, near: LatLng): string {
  const p = roundForPrivacy(near, 2);
  return `${text.trim().toLowerCase()}|${p.lat},${p.lon}`;
}

/** Forgets every cached name lookup (tests). */
export function clearNameMatchCache(): void {
  cache.clear();
}

export interface NameMatchOptions {
  near?: LatLng;
  client: Partial<Pick<RelayClient, 'placesByName'>>;
  signal?: AbortSignal;
}

function validPoint(p: LatLng | undefined): p is LatLng {
  return p !== undefined && Number.isFinite(p.lat) && Number.isFinite(p.lon);
}

/**
 * `found` with places named `text` near the user added, when `found` holds no business nearby (one
 * in another state doesn't answer a search for something close). Asks the
 * relay at most once per text and area. Without a location, or when the lookup fails, `found` is
 * returned as it is: the extra lookup never turns a search into an error. An abort is rethrown.
 */
export async function withNameMatches(
  text: string,
  found: Place[],
  { near, client, signal }: NameMatchOptions,
): Promise<Place[]> {
  if (!validPoint(near) || !client.placesByName) return found;
  if (hasBusiness(found.filter((p) => !isFar(p, near)))) return found;
  const key = cacheKey(text, near);
  let named = cache.get(key);
  if (!named) {
    try {
      named = await client.placesByName(text.trim(), near, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      return found;
    }
    cache.delete(key);
    cache.set(key, named);
    while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  }
  if (named.length === 0) return found;
  // A distant place the search did find stays first unless a nearby one has the typed name too.
  const merged = hasBusiness(found)
    ? mergeNameMatches(found, named)
    : mergeNameMatches(named, found);
  return nearbyFirst(text, merged, near);
}
