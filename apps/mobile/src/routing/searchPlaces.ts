import { roundForPrivacy, type LatLng, type Place } from '@sightroute/core';

import { getRelayClient, type RelayClient } from '../api/relay';
import { getLanguage } from '../i18n/language';
import { findBusinesses, mergeBusinessResults, withBusinessFallback } from './businessSearch';

/** Shorter text isn't sent at all. */
export const MIN_QUERY_LENGTH = 3;

/** Recent answers kept in memory per client, so retyping or going back costs no relay request. */
export const SEARCH_CACHE_SIZE = 30;
/** How long a remembered answer is reused. */
export const SEARCH_CACHE_TTL_MS = 10 * 60_000;

export interface SearchPlacesOptions {
  /** True for a full search (the search key); false for as-you-type suggestions. */
  full?: boolean;
  /** Bias toward this point (rounded to 0.01° by the client before it is sent). */
  near?: LatLng;
  /**
   * Whether a full search may let the relay ask its business-search fallback (TomTom). Default
   * true. CarPlay turns it off: it has no room for the credit TomTom results need.
   */
  fallback?: boolean;
  /** Defaults to the app's relay client. */
  client?: SearchClient;
  signal?: AbortSignal;
}

/**
 * What search needs from the relay client. Without `businesses`, no business search; without
 * `placesByName` either, no name matches are added.
 */
export type SearchClient = Pick<RelayClient, 'autocomplete' | 'search'> &
  Partial<Pick<RelayClient, 'placesByName' | 'businesses'>>;

/**
 * Looks places up through the relay. The one search path for the phone's search screen and for
 * CarPlay. Text shorter than 3 characters (after trimming) sends nothing and finds nothing.
 *
 * Near a known point, businesses by name (`businessSearch.ts`) are asked for beside the address
 * results and mixed in. A full search also allows the relay's fallback when they are few
 * (`withBusinessFallback`); suggestions while typing never do. With a relay that has no business
 * search, a full search that finds no business looks the text up as a place name instead, as
 * before.
 */
export function searchPlaces(text: string, options: SearchPlacesOptions = {}): Promise<Place[]> {
  const query = text.trim();
  if (query.length < MIN_QUERY_LENGTH) return Promise.resolve([]);
  let client: SearchClient;
  try {
    client = options.client ?? getRelayClient();
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error(String(err)));
  }
  const { near, signal } = options;
  const full = options.full === true;
  return Promise.all([
    remembered(client, full ? 'search' : 'autocomplete', query, near, signal),
    findBusinesses(query, near, { client, signal }),
  ]).then(([found, businesses]) => {
    const merged = businesses ? mergeBusinessResults(query, businesses, found) : found;
    if (!full) return merged;
    return withBusinessFallback(query, merged, {
      near,
      client,
      signal,
      fallback: options.fallback !== false,
    });
  });
}

/**
 * Recent answers, per client, in memory only for this app session (never written to disk: the
 * recents list is the only search history the app keeps). Keyed the way the relay sees a query:
 * the kind of search, the text trimmed and lower-cased, the bias rounded to 0.01° and the
 * language. Failures and aborts are never kept, so Retry always asks again.
 */
const sessionCaches = new WeakMap<object, Map<string, { at: number; places: Place[] }>>();

function remembered(
  client: SearchClient,
  kind: 'autocomplete' | 'search',
  query: string,
  near: LatLng | undefined,
  signal: AbortSignal | undefined,
): Promise<Place[]> {
  let cache = sessionCaches.get(client);
  if (!cache) {
    cache = new Map();
    sessionCaches.set(client, cache);
  }
  const bias =
    near && Number.isFinite(near.lat) && Number.isFinite(near.lon)
      ? roundForPrivacy(near, 2)
      : undefined;
  const key = `${kind}|${getLanguage()}|${bias ? `${bias.lat},${bias.lon}` : '-'}|${query.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at <= SEARCH_CACHE_TTL_MS) {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      return Promise.reject(err);
    }
    cache.delete(key); // most recently used last
    cache.set(key, hit);
    return Promise.resolve(hit.places);
  }
  cache.delete(key);
  const store = cache;
  return client[kind](query, near, signal).then((places) => {
    if (!signal?.aborted) {
      store.set(key, { at: Date.now(), places });
      while (store.size > SEARCH_CACHE_SIZE) store.delete(store.keys().next().value!);
    }
    return places;
  });
}
