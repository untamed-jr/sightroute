import type { LatLng, Place } from '@sightroute/core';

import { getRelayClient, type RelayClient } from '../api/relay';
import { withNameMatches } from './nameMatches';

/** Shorter text isn't sent at all. */
export const MIN_QUERY_LENGTH = 3;

export interface SearchPlacesOptions {
  /** True for a full search (the search key); false for as-you-type suggestions. */
  full?: boolean;
  /** Bias toward this point (rounded to 0.01° by the client before it is sent). */
  near?: LatLng;
  /** Defaults to the app's relay client. */
  client?: SearchClient;
  signal?: AbortSignal;
}

/** What search needs from the relay client. Without `placesByName`, no name matches are added. */
export type SearchClient = Pick<RelayClient, 'autocomplete' | 'search'> &
  Partial<Pick<RelayClient, 'placesByName'>>;

/**
 * Looks places up through the relay. The one search path for the phone's search screen and for
 * CarPlay. Text shorter than 3 characters (after trimming) sends nothing and finds nothing. A full
 * search that finds no business also looks the text up as a place name near the user
 * (`withNameMatches`); suggestions while typing never do.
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
  if (!options.full) return client.autocomplete(query, near, signal);
  return client
    .search(query, near, signal)
    .then((found) => withNameMatches(query, found, { near, client, signal }));
}
