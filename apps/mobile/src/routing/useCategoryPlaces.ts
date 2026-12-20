import {
  placesByDistance,
  type LatLng,
  type PlaceCategory,
  type PlaceDistance,
} from '@sightroute/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getRelayClient, type RelayClient } from '../api/relay';
import { getRouteOrigin } from './location';

export type CategoryStatus = 'idle' | 'loading' | 'ready' | 'error' | 'no_location';

export interface CategoryPlacesState {
  /** Places of the chosen category, nearest first, with their distance from the phone. */
  results: PlaceDistance[];
  status: CategoryStatus;
  /** Asks again now, e.g. after "temporarily unavailable" or once location is on. */
  retry: () => void;
}

export interface CategoryPlacesOptions {
  /** Defaults to the app's relay client. */
  client?: Pick<RelayClient, 'places'>;
  /**
   * Where the phone is. Defaults to a recent fix, or a fresh one when there is none (as route
   * planning does), so distances aren't measured from a stale position. Never prompts.
   */
  getNear?: () => Promise<LatLng | undefined>;
}

const NONE: PlaceDistance[] = [];

async function currentPosition(): Promise<LatLng | undefined> {
  return (await getRouteOrigin()) ?? undefined;
}

/**
 * Places of `category` near the phone, for the search screen's quick chips. Sends only the
 * category and the phone's position rounded to 0.01° (about 1 km); distances and their order are
 * worked out on the phone from its precise position. Each category is asked for once per screen:
 * tapping its chip again reuses the answer (Retry asks again). `null` shows nothing.
 */
export function useCategoryPlaces(
  category: PlaceCategory | null,
  options: CategoryPlacesOptions = {},
): CategoryPlacesState {
  const [state, setState] = useState<{ results: PlaceDistance[]; status: CategoryStatus }>({
    results: NONE,
    status: 'idle',
  });
  const [attempt, setAttempt] = useState(0);
  const cache = useRef(new Map<PlaceCategory, PlaceDistance[]>());
  const opts = useRef(options);
  opts.current = options;

  useEffect(() => {
    if (category === null) {
      setState({ results: NONE, status: 'idle' });
      return;
    }
    const cached = cache.current.get(category);
    if (cached) {
      setState({ results: cached, status: 'ready' });
      return;
    }
    setState({ results: NONE, status: 'loading' });
    const controller = new AbortController();

    const run = async (): Promise<void> => {
      const { client, getNear = currentPosition } = opts.current;
      const near = await getNear();
      if (controller.signal.aborted) return;
      if (!near) {
        setState({ results: NONE, status: 'no_location' });
        return;
      }
      try {
        const places = await (client ?? getRelayClient()).places(category, near, controller.signal);
        if (controller.signal.aborted) return;
        const results = placesByDistance(places, near);
        cache.current.set(category, results);
        setState({ results, status: 'ready' });
      } catch {
        if (controller.signal.aborted) return;
        setState({ results: NONE, status: 'error' });
      }
    };
    void run();
    return () => controller.abort();
  }, [category, attempt]);

  const retry = useCallback(() => {
    if (category !== null) cache.current.delete(category);
    setAttempt((n) => n + 1);
  }, [category]);

  return { ...state, retry };
}
