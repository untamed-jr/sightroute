import type { CameraIndex, CameraType, PlannedRoutes, ScoredRoute } from '@sightroute/core';

import {
  extraMinutes,
  fastestRoute,
  summarizeRouteCameras,
  type RouteCameraSummary,
} from './cameraSummary';

/** Cameras on one compared route, with a count for each type. */
export interface ComparedCameras extends RouteCameraSummary {
  byType: Record<CameraType, number>;
}

/** One side of the comparison. */
export interface RouteOption {
  route: ScoredRoute;
  /** `null` without camera data: then the option makes no camera claims. */
  cameras: ComparedCameras | null;
  /** Whole minutes over the fastest route (0 for the fastest itself). */
  extraMinutes: number;
}

/** The fastest route and the Privacy route of one plan, side by side. */
export interface RouteComparison {
  fastest: RouteOption;
  /** Set for a Privacy plan whose pick is not the fastest route. */
  privacy?: RouteOption;
  /** A Privacy plan whose pick is the fastest route itself: there is nothing to trade. */
  samePrivacy: boolean;
}

function camerasOf(
  route: ScoredRoute,
  index: CameraIndex | null,
  types: readonly CameraType[],
): ComparedCameras | null {
  if (!index) return null;
  const summary = summarizeRouteCameras(route, index, types);
  const byType: Record<CameraType, number> = { alpr: 0, speed: 0, red_light: 0 };
  for (const hit of summary.hits) byType[hit.camera.type] += 1;
  return { ...summary, byType };
}

/**
 * Reads the fastest and Privacy routes from a plan, with no new request: a Privacy plan always
 * keeps both (the planner's baseline and its pick). Cameras are counted the way the route cards
 * count them, for every type that alerts, so a Privacy route that misses the plate readers but
 * passes red-light cameras still shows them.
 */
export function compareRoutes(
  plan: PlannedRoutes,
  index: CameraIndex | null,
  types: readonly CameraType[],
): RouteComparison {
  const fastest = fastestRoute(plan) ?? plan.routes[0]!;
  const option = (route: ScoredRoute): RouteOption => ({
    route,
    cameras: camerasOf(route, index, types),
    extraMinutes: extraMinutes(route, fastest),
  });
  const pick =
    plan.mode === 'privacy' ? plan.routes.find((r) => r.id === plan.recommendedId) : undefined;
  return {
    fastest: option(fastest),
    privacy: pick && pick.id !== fastest.id ? option(pick) : undefined,
    samePrivacy: pick !== undefined && pick.id === fastest.id,
  };
}

/**
 * Whether reroutes on the picked route keep planning around cameras. A Privacy plan does, unless
 * the driver explicitly picked the fastest route over a different Privacy route: rerouting that
 * trip around cameras would pull them back onto the detour they turned down.
 *
 * `switchOn` is the Privacy route switch. With it off (a one-off comparison), the trip goes
 * Privacy only if the driver picked a Privacy route that differs from the fastest: when the
 * Privacy pick is the fastest route itself, they chose nothing that avoids cameras.
 */
export function privacyForPick(plan: PlannedRoutes, pickedId: string, switchOn: boolean): boolean {
  if (plan.mode !== 'privacy') return false;
  const fastest = fastestRoute(plan);
  if (!switchOn) return fastest === undefined || pickedId !== fastest.id;
  return !(fastest && pickedId === fastest.id && fastest.id !== plan.recommendedId);
}
