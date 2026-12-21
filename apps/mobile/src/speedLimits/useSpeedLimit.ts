import type { Fix, LatLng } from '@sightroute/core';
import { useEffect, useReducer, useState } from 'react';
import { AppState } from 'react-native';

import { getRelayClient } from '../api/relay';
import { createLiveSpeedLimit, type LiveSpeedLimitDeps } from '../nav/liveSpeedLimit';
import { packLimitAt, warmNeighbour, type PacksAt } from './packLookup';
import { getPackManager } from './packs';
import { createSpeedLimitFeed, type SourcedLimit } from './speedLimitFeed';

const defaultRequest: LiveSpeedLimitDeps['request'] = (trace, signal) =>
  getRelayClient().speedLimit(trace, signal);

const defaultPacksAt: PacksAt = (lat, lon) => getPackManager().packsAt(lat, lon);

export interface SpeedLimitSources {
  request?: LiveSpeedLimitDeps['request'];
  packsAt?: PacksAt;
}

/**
 * The posted limit for the road the driver is on, for a trip with no route to read it from:
 * from the speed-limit packs on the phone first, else from the live lookup through the relay
 * (`speedLimitFeed.ts`). Fed every new fix while `wanted`, cleared when not, stopped when the
 * trip ends.
 */
export function useSpeedLimit(
  fix: Fix | undefined,
  wanted: boolean,
  sources: SpeedLimitSources = {},
): SourcedLimit | null {
  const { request = defaultRequest, packsAt = defaultPacksAt } = sources;
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [feed] = useState(() => {
    let step = 0;
    const live = createLiveSpeedLimit({
      request: (t, s) => request(t, s),
      now: Date.now,
      onChange: changed,
    });
    return createSpeedLimitFeed({
      live,
      now: Date.now,
      onChange: changed,
      lookup: (f) => {
        const packs = packsAt(f.lat, f.lon);
        const hit = packLimitAt(packs, f);
        // Between fixes, decode a tile the driver may enter next.
        if (packs.length > 0) {
          const s = step++;
          setTimeout(() => warmNeighbour(packs, f.lat, f.lon, s), 0);
        }
        return hit;
      },
    });
  });
  useEffect(() => {
    if (fix) feed.update(fix, wanted);
    else if (!wanted) feed.stop();
  }, [feed, fix, wanted]);
  useEffect(() => () => feed.stop(), [feed]);
  return feed.limit();
}

/** How often a phone that isn't moving is looked at again (the pack manager throttles further). */
export const PARKED_CHECK_MS = 60_000;

/**
 * Auto mode for the speed-limit packs: tells the pack manager where the driver is (throttled
 * there) and which route they're about to drive, so the packs for those states download. The place is
 * passed on again every minute and when the app comes back to the front: at home the phone doesn't
 * move, but that is where it gets Wi-Fi.
 */
export function useSpeedLimitPackDownloads(
  point: LatLng | undefined,
  route?: readonly LatLng[],
): void {
  const lat = point?.lat;
  const lon = point?.lon;
  useEffect(() => {
    if (lat === undefined || lon === undefined) return;
    const note = () => {
      void getPackManager()
        .noteLocation({ lat, lon })
        .catch(() => undefined);
    };
    note();
    const timer = setInterval(note, PARKED_CHECK_MS);
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') note();
    });
    return () => {
      clearInterval(timer);
      active.remove();
    };
  }, [lat, lon]);
  useEffect(() => {
    if (!route || route.length === 0) return;
    void getPackManager()
      .noteRoute(route)
      .catch(() => undefined);
  }, [route]);
}
