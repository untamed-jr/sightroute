import type { LatLng, Place } from '@sightroute/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getRelayClient } from '../api/relay';
import { withBusinessFallback } from './businessSearch';
import { NAME_SEARCH_PAUSE_MS } from './nameMatches';
import { MIN_QUERY_LENGTH, searchPlaces, type SearchClient } from './searchPlaces';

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
  client?: SearchClient;
  /** Bias toward this point (rounded to 0.01° by the client before it is sent). */
  near?: LatLng;
}

/**
 * Debounced place search for the search screen. Each keystroke cancels the pending timer and
 * aborts the request in flight, so only the latest text is ever answered. Text shorter than
 * 3 characters (after trimming) sends nothing.
 *
 * When typing stays paused for `NAME_SEARCH_PAUSE_MS` after the suggestions came back and they
 * hold no business, the text is looked up as a place name and those matches are mixed in
 * (`withBusinessFallback`). If the phone's position arrives only after that, nearby businesses are
 * looked up then. The search key does the same straight away (in `searchPlaces`).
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
  /** The follow-up of the current results, kept when it had to run without a position. */
  const waitingForNear = useRef<(() => void) | null>(null);

  useEffect(() => {
    waitingForNear.current = null;
    if (query.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setStatus('idle');
      return;
    }
    setStatus('loading');
    const controller = new AbortController();
    const full = submitted.current === query;
    const delay = full ? 0 : SEARCH_DEBOUNCE_MS;

    let nameTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      const { client, near } = opts.current;
      const signal = controller.signal;
      searchPlaces(query, { full, near, client, signal }).then(
        (places) => {
          if (signal.aborted) return;
          setResults(places);
          setStatus('ready');
          if (full) return;
          const followUp = () => {
            let lookup: SearchClient;
            try {
              lookup = client ?? getRelayClient();
            } catch {
              return;
            }
            const near = opts.current.near;
            // No position yet: nearby places can only be asked for once it is known.
            if (!near) waitingForNear.current = followUp;
            withBusinessFallback(query, places, { near, client: lookup, signal }).then(
              (merged) => {
                if (!signal.aborted && merged !== places) setResults(merged);
              },
              () => undefined,
            );
          };
          nameTimer = setTimeout(followUp, NAME_SEARCH_PAUSE_MS);
        },
        () => {
          if (signal.aborted) return;
          setStatus('error');
        },
      );
    }, delay);

    return () => {
      clearTimeout(timer);
      if (nameTimer !== undefined) clearTimeout(nameTimer);
      controller.abort();
    };
  }, [query, attempt]);

  const located = options.near !== undefined;
  useEffect(() => {
    if (!located) return;
    const followUp = waitingForNear.current;
    waitingForNear.current = null;
    followUp?.();
  }, [located]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const submit = useCallback(() => {
    submitted.current = query;
    setAttempt((n) => n + 1);
  }, [query]);

  return { results, status, retry, submit };
}
