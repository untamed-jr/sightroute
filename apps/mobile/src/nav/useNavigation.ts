import { planRoutes, type CameraIndex, type Fix, type Place } from '@sightroute/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { getRelayClient } from '../api/relay';
import { avoidTypesFor } from '../routing/cameraSummary';
import { roadAvoidsOf, useSettings } from '../state/settings';
import { selectedRoute, useTrip } from '../state/trip';
import { startTripTracking } from './locationTask';
import {
  createNavigationSession,
  type FixContext,
  type NavDeps,
  type NavigationSession,
  type NavSnapshot,
} from './navigationSession';
import { voice } from './voice';

export interface UseNavigationOptions {
  /** 'route': follow the trip's selected route. 'drive': alerts only, no route. */
  mode: 'route' | 'drive';
  /** Camera index for scoring reroutes; null while camera data is loading. */
  index: CameraIndex | null;
  /** In-trip mute: silences voice guidance. */
  muted?: boolean;
  /** Called with every fix and the trip state for that fix (feed camera alerts from here). */
  onFix?: (fix: Fix, context: FixContext) => void;
  deps?: Partial<NavDeps>;
}

export interface Navigation extends NavSnapshot {
  /** Where the trip is going (route mode); kept after arrival clears the trip. */
  destination?: Place;
  /** The stops still ahead, in order (route mode). */
  stops: Place[];
  /** All the trip's stops as it started, reached or not: names the arrivals on the route. */
  tripStops: Place[];
  /** The stop reached most recently, if any: what the "arrived at stop" note names. */
  lastStop?: Place;
  /** Ends the trip: stops location tracking and speech, and clears the trip. */
  end(): void;
}

const defaultDeps: NavDeps = {
  startTracking: startTripTracking,
  planRoutes,
  getRelayClient,
  now: Date.now,
  say: (line) => voice.say(line),
  silence: () => voice.silence(),
};

/**
 * Runs a navigation or Drive session for as long as the component is mounted.
 *
 * - Route mode follows `selectedRoute(useTrip.getState())`: progress, voice guidance, rerouting
 *   when off the route (at most once per 10 s, with the trip's Privacy route choice, through the
 *   stops still ahead), each stop reached on the way (dropped from the trip, guidance carries on)
 *   and arrival within 30 m of the destination, which stops tracking and clears the trip.
 * - Drive mode only tracks location, for camera alerts and the speed readout.
 *
 * Location tracking always stops on unmount, on `end()` and on arrival.
 */
export function useNavigation(options: UseNavigationOptions): Navigation {
  const { mode } = options;
  const deps = useMemo(() => ({ ...defaultDeps, ...options.deps }), [options.deps]);

  // Read by the session's callbacks, so they always see the latest values.
  const live = useRef({
    index: options.index,
    muted: options.muted ?? false,
    onFix: options.onFix,
  });
  useEffect(() => {
    live.current = { index: options.index, muted: options.muted ?? false, onFix: options.onFix };
  });

  const [destination] = useState(() =>
    mode === 'route' ? useTrip.getState().destination : undefined,
  );
  // The trip's stops as it started; the session counts how many have been reached.
  const [tripStops] = useState<Place[]>(() => (mode === 'route' ? useTrip.getState().stops : []));
  const sessionRef = useRef<NavigationSession | null>(null);
  const [snapshot, setSnapshot] = useState<NavSnapshot>(() => ({
    mode,
    status: 'starting',
    route: mode === 'route' ? selectedRoute(useTrip.getState()) : undefined,
    weakSignal: false,
    rerouting: false,
    rerouteUnavailable: false,
    rerouteDegraded: false,
    offRoute: false,
    stopsReached: 0,
    stopsAhead: mode === 'route' ? useTrip.getState().stops.length : 0,
  }));

  useEffect(() => {
    const trip = useTrip.getState();
    // Reroutes plan the way the route being driven was planned: the trip's Privacy route choice
    // and the camera types avoided when it started, even if Settings change on the way.
    const avoidTypes = avoidTypesFor(useSettings.getState().avoidEnforcementCameras);
    const roadAvoids = roadAvoidsOf(useSettings.getState());
    const session = createNavigationSession(
      {
        mode,
        route: mode === 'route' ? selectedRoute(trip) : undefined,
        destination: mode === 'route' ? trip.destination : undefined,
        stops: mode === 'route' ? trip.stops : [],
        privacy: trip.privacy,
        getIndex: () => live.current.index,
        getAvoidTypes: () => avoidTypes,
        getRoadAvoids: () => roadAvoids,
        getUnits: () => useSettings.getState().units,
        getSpeedLimits: () => useSettings.getState().showSpeedLimit,
        isMuted: () => live.current.muted,
        onFix: (fix, context) => live.current.onFix?.(fix, context),
        // Keep the trip store in step, so the rest of the app sees the route being driven.
        onReroute: (planned) => useTrip.getState().setPlanned(planned, trip.privacy),
        // The stop just reached leaves the trip; reroutes and the other display see the rest.
        onArriveAtStop: () => useTrip.getState().reachStop(),
        onArrive: () => {
          useTrip.getState().clear();
        },
      },
      deps,
    );
    sessionRef.current = session;
    const unsubscribe = session.subscribe(() => setSnapshot(session.getSnapshot()));
    setSnapshot(session.getSnapshot());
    if (mode === 'drive') trip.setDriving(true);
    else trip.setNavigating(true);
    session.start();

    return () => {
      unsubscribe();
      // The app must never keep location running after the screen is gone.
      session.stop();
      sessionRef.current = null;
      const t = useTrip.getState();
      if (mode === 'drive') t.setDriving(false);
      else t.setNavigating(false);
    };
  }, [mode, deps]);

  // Muting stops a guidance line that is being spoken.
  const muted = options.muted ?? false;
  useEffect(() => {
    if (muted) deps.silence();
  }, [muted, deps]);

  const end = useCallback(() => {
    sessionRef.current?.stop();
    const t = useTrip.getState();
    if (mode === 'drive') t.setDriving(false);
    else t.clear();
  }, [mode]);

  const { stopsReached } = snapshot;
  const stops = useMemo(() => tripStops.slice(stopsReached), [tripStops, stopsReached]);
  const lastStop = stopsReached > 0 ? tripStops[stopsReached - 1] : undefined;
  return useMemo(
    () => ({ ...snapshot, destination, stops, tripStops, lastStop, end }),
    [snapshot, destination, stops, tripStops, lastStop, end],
  );
}
