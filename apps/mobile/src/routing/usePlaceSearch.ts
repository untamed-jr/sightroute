import type { LatLng, Place } from '@sightroute/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { RelayClient } from '../api/relay';
import { MIN_QUERY_LENGTH, searchPlaces } from './searchPlaces';

export { MIN_QUERY_LENGTH } from './searchPlaces';

/** Wait this long after the last keystroke before asking the relay. */
export const SEARCH_DEBOUNCE_MS = 300;

export type SearchStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PlaceSearchState {
  /** Results for the latest completed query (kept while the next one loads, to avoid flicker). */
  results: Place[];
  status: SearchStatus;
  /** Searches again now, e.g. after "Search is temporarily unavailable". */
  retry: () => void;
  /** Runs a full search now, skipping the debounce (the keyboard's search key). */
  submit: () => void;
}

export interface PlaceSearchOptions {
  /** Defaults to the app's relay client. */
  client?: Pick<RelayClient, 'autocomplete' | 'search'>;
  /** Bias toward this point (rounded to 0.01° by the client before it is sent). */
  near?: LatLng;
}

/**
 * Debounced place search for the search screen. Each keystroke cancels the pending timer and
 * aborts the request in flight, so only the latest text is ever answered. Text shorter than
 * 3 characters (after trimming) sends nothing.
 */
export function usePlaceSearch(text: string, options: PlaceSearchOptions = {}): PlaceSearchState {
  const query = text.trim();
  const [results, setResults] = useState<Place[]>([]);
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [attempt, setAttempt] = useState(0);
  /** The query the user pressed the search key for; that query gets a full search. */
  const submitted = useRef<string | null>(null);

  // Read the client and bias through a ref: the bias arrives after the first keystrokes and
  // must not trigger a request of its own.
  const opts = useRef(options);
  opts.current = options;

  useEffect(() => {
    if (query.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setStatus('idle');
      return;
    }
    setStatus('loading');
    const controller = new AbortController();
    const full = submitted.current === query;
    const delay = full ? 0 : SEARCH_DEBOUNCE_MS;

    const timer = setTimeout(() => {
      const { client, near } = opts.current;
      searchPlaces(query, { full, near, client, signal: controller.signal }).then(
        (places) => {
          if (controller.signal.aborted) return;
          setResults(places);
          setStatus('ready');
        },
        () => {
          if (controller.signal.aborted) return;
          setStatus('error');
        },
      );
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const submit = useCallback(() => {
    submitted.current = query;
    setAttempt((n) => n + 1);
  }, [query]);

  return { results, status, retry, submit };
}
