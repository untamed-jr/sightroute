import {
  haversineMeters,
  memoizeRouteProvider,
  type CameraIndex,
  type LatLng,
  type MemoizedRouteProvider,
  type Place,
  type PlannedRoutes,
  type RouteProvider,
} from '@sightroute/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getRelayClient } from '../api/relay';
import { useLanguage } from '../i18n/language';
import { getRouteOrigin } from './location';

import { useCameraIndex } from '../data/useCameraIndex';
import { roadAvoidsOf, useSettings } from '../state/settings';
import { stopsKey } from '../state/trip';
import { planTrip, type PlanError } from './planTrip';

export { classifyPlanError, type PlanError } from './planTrip';

export interface PlannedRoutesState {
  data?: PlannedRoutes;
  error?: PlanError;
  loading: boolean;
  /**
   * The stops (`stopsKey`) that `data` or `error` was planned for. Always the stops passed in
   * when set: a plan made for other stops is never returned.
   */
  stopsKey?: string;
  /** Plans again from scratch (a fresh location fix, no cached plans). */
  retry: () => void;
}

/** Replaceable parts, for tests. Each defaults to the app's real one. */
export interface PlannerDeps {
  provider?: RouteProvider;
  /** A camera index to plan with. `null` means "no cameras known"; omit to use the app's. */
  index?: CameraIndex | null;
  getOrigin?: () => Promise<LatLng | null>;
}

interface PlanState {
  data?: PlannedRoutes;
  error?: PlanError;
  loading: boolean;
  /** The stops `data` or `error` belongs to. */
  stopsKey?: string;
}

const NO_STOPS: readonly Place[] = [];

/**
 * A new fix this close to the last plan's start, this soon after it, is GPS jitter (the map puck
 * keeps updating while the phone sits still): the plan keeps the earlier start, so its first
 * request matches the earlier one and is answered from memory instead of costing a relay request.
 */
export const ORIGIN_JITTER_METERS = 25;
export const ORIGIN_REUSE_MS = 2 * 60_000;

/**
 * Plans routes from the current location to `destination`, through `stops` in order, with core's `planRoutes`, through the
 * relay. With `privacy` on it plans around plate readers (plus speed and red-light cameras when
 * the user asked for that in Settings). Re-plans when `privacy`, those settings or the camera
 * index change; plans already made on this screen are reused when toggling back.
 *
 * Stops are compared by place and position, not by array identity, so the same stops in a new
 * array don't re-plan.
 *
 * Waits while the camera dataset is still loading, so camera counts are never shown as zero by
 * mistake. If the dataset failed to load, plans without cameras.
 *
 * With `enabled` false nothing is planned and the last result is kept: the route preview stays
 * mounted under a trip being driven, whose stops change as each is reached, and must not spend
 * relay credits on plans nobody sees. A plan for stops other than `stops` is never returned, not
 * even for the one render between a change of stops and the new plan starting.
 */
export function usePlannedRoutes(
  destination: Place | undefined,
  privacy: boolean,
  deps: PlannerDeps = {},
  stops: readonly Place[] = NO_STOPS,
  enabled = true,
): PlannedRoutesState {
  const camera = useCameraIndex();
  const units = useSettings((s) => s.units);
  const avoidEnforcement = useSettings((s) => s.avoidEnforcementCameras);
  const avoidTolls = useSettings((s) => s.avoidTolls);
  const avoidHighways = useSettings((s) => s.avoidHighways);
  const avoidFerries = useSettings((s) => s.avoidFerries);
  const speedLimits = useSettings((s) => s.showSpeedLimit);

  const injectedIndex = 'index' in deps;
  const index = injectedIndex ? (deps.index ?? null) : camera.index;
  const indexLoading = !injectedIndex && camera.index === null && camera.status === 'loading';

  // Read the replaceable parts through a ref so a new `deps` object doesn't re-plan.
  const parts = useRef(deps);
  parts.current = deps;

  const cache = useRef(new Map<string, PlannedRoutes>());
  // Route answers this screen already has. The fastest and the Privacy plan for a trip start with
  // the same request, so whichever comes second doesn't send it again (one Geoapify call saved).
  const routes = useRef<MemoizedRouteProvider | null>(null);
  routes.current ??= memoizeRouteProvider({
    route: (req, signal) => (parts.current.provider ?? getRelayClient()).route(req, signal),
  });
  const lastOrigin = useRef<{ point: LatLng; at: number } | null>(null);
  const cacheIndex = useRef<CameraIndex | null>(index);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PlanState>({ loading: destination !== undefined });

  const destId = destination?.id;
  const destLat = destination?.lat;
  const destLon = destination?.lon;
  const stopKey = stopsKey(stops);
  // Turn instructions come back in the app's language, so a change re-plans.
  const language = useLanguage();
  // The relay client adds the language at send time, so remembered answers are in the old one.
  const routesLanguage = useRef(language);
  // The stops of the latest render, read when `stopKey` changes.
  const stopList = useRef(stops);
  stopList.current = stops;

  useEffect(() => {
    if (!enabled) return;
    if (destLat === undefined || destLon === undefined) {
      setState({ loading: false });
      return;
    }
    if (indexLoading) {
      setState({ loading: true });
      return;
    }
    if (cacheIndex.current !== index) {
      cache.current.clear();
      cacheIndex.current = index;
    }
    if (routesLanguage.current !== language) {
      routes.current?.clear();
      routesLanguage.current = language;
    }
    const roadAvoids = roadAvoidsOf({ avoidTolls, avoidHighways, avoidFerries });
    const key = `${destId}|${destLat},${destLon}|${stopKey}|${privacy}|${avoidEnforcement}|${units}|${roadAvoids.join(',')}|${speedLimits}|${language}`;
    const cached = cache.current.get(key);
    if (cached) {
      setState({ data: cached, loading: false, stopsKey: stopKey });
      return;
    }

    const controller = new AbortController();
    let active = true;
    setState({ loading: true });

    const run = async (): Promise<void> => {
      const result = await planTrip({
        destination: { lat: destLat, lon: destLon },
        stops: stopList.current.map((s) => ({ lat: s.lat, lon: s.lon })),
        privacy,
        index,
        units,
        avoidEnforcement,
        speedLimits,
        roadAvoids,
        signal: controller.signal,
        provider: routes.current ?? undefined,
        getOrigin: async () => {
          const fresh = await (parts.current.getOrigin ?? getRouteOrigin)();
          if (!fresh) return fresh;
          const last = lastOrigin.current;
          const now = Date.now();
          if (
            last &&
            now - last.at <= ORIGIN_REUSE_MS &&
            haversineMeters(last.point, fresh) <= ORIGIN_JITTER_METERS
          ) {
            return last.point;
          }
          lastOrigin.current = { point: fresh, at: now };
          return fresh;
        },
      });
      if (!active || controller.signal.aborted) return;
      if (result.error) {
        setState({ error: result.error, loading: false, stopsKey: stopKey });
        return;
      }
      cache.current.set(key, result.data);
      setState({ data: result.data, loading: false, stopsKey: stopKey });
    };
    void run();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    destId,
    destLat,
    destLon,
    stopKey,
    privacy,
    avoidEnforcement,
    avoidTolls,
    avoidHighways,
    avoidFerries,
    speedLimits,
    language,
    units,
    index,
    indexLoading,
    attempt,
    enabled,
  ]);

  const retry = useCallback(() => {
    cache.current.clear();
    routes.current?.clear();
    lastOrigin.current = null;
    setAttempt((n) => n + 1);
  }, []);

  // Planned for other stops (they changed this render, or while disabled): not this trip's plan.
  if (state.stopsKey !== undefined && state.stopsKey !== stopKey) {
    return { loading: enabled, retry };
  }
  return { ...state, retry };
}
