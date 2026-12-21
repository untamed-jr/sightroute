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
 * Categories (or Pelias layers) that are addresses, roads or areas rather than businesses or
 * other places people look up by name.
 */
const NOT_A_BUSINESS = new Set([
  'address',
  'street',
  'postalcode',
  'neighbourhood',
  'borough',
  'locality',
  'county',
  'region',
  'country',
  'building',
]);

function isBusiness(place: Place): boolean {
  const category = place.category;
  if (!category) return false;
  return !NOT_A_BUSINESS.has(category.split('.')[0]!);
}

/** Whether a search found any business, venue or other named place (not only addresses). */
export function hasBusiness(places: readonly Place[]): boolean {
  return places.some(isBusiness);
}

function samePlace(a: Place, b: Place): boolean {
  if (a.id === b.id) return true;
  return (
    a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
    haversineMeters(a, b) <= SAME_PLACE_METERS
  );
}

/** Name matches first (the search found no business, so they are likelier what was meant). */
export function mergeNameMatches(named: readonly Place[], found: readonly Place[]): Place[] {
  const out: Place[] = [];
  for (const place of [...named, ...found]) {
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
 * `found` with places named `text` near the user added, when `found` holds no business. Asks the
 * relay at most once per text and area. Without a location, or when the lookup fails, `found` is
 * returned as it is: the extra lookup never turns a search into an error. An abort is rethrown.
 */
export async function withNameMatches(
  text: string,
  found: Place[],
  { near, client, signal }: NameMatchOptions,
): Promise<Place[]> {
  if (hasBusiness(found) || !validPoint(near) || !client.placesByName) return found;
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
  return named.length > 0 ? mergeNameMatches(named, found) : found;
}
