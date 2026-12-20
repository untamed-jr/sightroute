import {
  CameraIndex,
  NoRouteError,
  planRoutes,
  ValhallaError,
  type LatLng,
  type PlannedRoutes,
  type RoadAvoid,
  type RouteProvider,
  type Units,
} from '@sightroute/core';

import { getRelayClient } from '../api/relay';
import { avoidTypesFor } from './cameraSummary';
import { getRouteOrigin } from './location';

export type PlanError = 'unavailable' | 'no_route' | 'no_location';

/** Maps a planning failure to what the route preview shows. */
export function classifyPlanError(err: unknown): PlanError {
  if (err instanceof NoRouteError) return 'no_route';
  if (err instanceof ValhallaError && err.noRoute) return 'no_route';
  return 'unavailable';
}

export interface PlanTripInput {
  destination: LatLng;
  /** Stops before the destination, in order. The plan covers the whole trip through them. */
  stops?: readonly LatLng[];
  /** Plan around cameras (Privacy route) or take the fastest route. */
  privacy: boolean;
  /** `null` when camera data isn't available: the plan is then made without cameras. */
  index: CameraIndex | null;
  units: Units;
  /** The "Also avoid speed & red-light cameras" setting. */
  avoidEnforcement: boolean;
  /** Ask for speed limits along the routes (one more relay credit per request). */
  speedLimits?: boolean;
  /** Road features to avoid (Settings → Route options); every planner round keeps them. */
  roadAvoids?: RoadAvoid[];
  signal?: AbortSignal;
  /** Defaults to the app's relay client. */
  provider?: RouteProvider;
  /** Defaults to the phone's location. */
  getOrigin?: () => Promise<LatLng | null>;
}

export type PlanTripResult =
  | { data: PlannedRoutes; origin: LatLng; error?: undefined }
  | { error: PlanError; data?: undefined };

const EMPTY_INDEX = new CameraIndex([]);

/**
 * Plans routes from where the phone is to `destination` (through `stops`, if any), through the relay, with core's
 * `planRoutes`. The one planning path for the phone's route preview and for CarPlay.
 *
 * Never rejects: a failure comes back as `error`. After `signal` aborts the result means nothing
 * and the caller should drop it.
 */
export async function planTrip(input: PlanTripInput): Promise<PlanTripResult> {
  try {
    const origin = await (input.getOrigin ?? getRouteOrigin)();
    if (!origin) return { error: 'no_location' };
    const data = await planRoutes(
      input.provider ?? getRelayClient(),
      {
        origin,
        destination: { lat: input.destination.lat, lon: input.destination.lon },
        ...(input.stops && input.stops.length > 0
          ? { stops: input.stops.map((s) => ({ lat: s.lat, lon: s.lon })) }
          : {}),
        units: input.units,
        ...(input.speedLimits ? { speedLimits: true } : {}),
        ...(input.roadAvoids && input.roadAvoids.length > 0 ? { avoid: input.roadAvoids } : {}),
      },
      input.index ?? EMPTY_INDEX,
      {
        privacy: input.privacy,
        avoidTypes: avoidTypesFor(input.avoidEnforcement),
        signal: input.signal,
      },
    );
    return { data, origin };
  } catch (err) {
    return { error: classifyPlanError(err) };
  }
}
