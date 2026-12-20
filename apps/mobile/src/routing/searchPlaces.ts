import type { LatLng, Place } from '@sightroute/core';

import { getRelayClient, type RelayClient } from '../api/relay';

/** Shorter text isn't sent at all. */
export const MIN_QUERY_LENGTH = 3;

export interface SearchPlacesOptions {
  /** True for a full search (the search key); false for as-you-type suggestions. */
  full?: boolean;
  /** Bias toward this point (rounded to 0.01° by the client before it is sent). */
  near?: LatLng;
  /** Defaults to the app's relay client. */
  client?: Pick<RelayClient, 'autocomplete' | 'search'>;
  signal?: AbortSignal;
}

/**
 * Looks places up through the relay. The one search path for the phone's search screen and for
 * CarPlay. Text shorter than 3 characters (after trimming) sends nothing and finds nothing.
 */
export function searchPlaces(text: string, options: SearchPlacesOptions = {}): Promise<Place[]> {
  const query = text.trim();
  if (query.length < MIN_QUERY_LENGTH) return Promise.resolve([]);
  let client: Pick<RelayClient, 'autocomplete' | 'search'>;
  try {
    client = options.client ?? getRelayClient();
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error(String(err)));
  }
  return options.full
    ? client.search(query, options.near, options.signal)
    : client.autocomplete(query, options.near, options.signal);
}
