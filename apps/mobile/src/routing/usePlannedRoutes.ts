import type { CameraIndex, LatLng, Place, PlannedRoutes, RouteProvider } from '@sightroute/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useCameraIndex } from '../data/useCameraIndex';
import { roadAvoidsOf, useSettings } from '../state/settings';
import { planTrip, type PlanError } from './planTrip';

export { classifyPlanError, type PlanError } from './planTrip';

export interface PlannedRoutesState {
  data?: PlannedRoutes;
  error?: PlanError;
  loading: boolean;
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
}

/**
 * Plans routes from the current location to `destination` with core's `planRoutes`, through the
 * relay. With `privacy` on it plans around plate readers (plus speed and red-light cameras when
 * the user asked for that in Settings). Re-plans when `privacy`, those settings or the camera
 * index change; plans already made on this screen are reused when toggling back.
 *
 * Waits while the camera dataset is still loading, so camera counts are never shown as zero by
 * mistake. If the dataset failed to load, plans without cameras.
 */
export function usePlannedRoutes(
  destination: Place | undefined,
  privacy: boolean,
  deps: PlannerDeps = {},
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
  const cacheIndex = useRef<CameraIndex | null>(index);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PlanState>({ loading: destination !== undefined });

  const destId = destination?.id;
  const destLat = destination?.lat;
  const destLon = destination?.lon;

  useEffect(() => {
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
    const roadAvoids = roadAvoidsOf({ avoidTolls, avoidHighways, avoidFerries });
    const key = `${destId}|${destLat},${destLon}|${privacy}|${avoidEnforcement}|${units}|${roadAvoids.join(',')}|${speedLimits}`;
    const cached = cache.current.get(key);
    if (cached) {
      setState({ data: cached, loading: false });
      return;
    }

    const controller = new AbortController();
    let active = true;
    setState({ loading: true });

    const run = async (): Promise<void> => {
      const result = await planTrip({
        destination: { lat: destLat, lon: destLon },
        privacy,
        index,
        units,
        avoidEnforcement,
        speedLimits,
        roadAvoids,
        signal: controller.signal,
        provider: parts.current.provider,
        getOrigin: parts.current.getOrigin,
      });
      if (!active || controller.signal.aborted) return;
      if (result.error) {
        setState({ error: result.error, loading: false });
        return;
      }
      cache.current.set(key, result.data);
      setState({ data: result.data, loading: false });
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
    privacy,
    avoidEnforcement,
    avoidTolls,
    avoidHighways,
    avoidFerries,
    speedLimits,
    units,
    index,
    indexLoading,
    attempt,
  ]);

  const retry = useCallback(() => {
    cache.current.clear();
    setAttempt((n) => n + 1);
  }, []);

  return { ...state, retry };
}
