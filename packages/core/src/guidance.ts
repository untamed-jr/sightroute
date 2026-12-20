import type { RouteProgress } from './progress';
import type { Maneuver, Route, Units } from './types';

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

/** A maneuver still ahead, with how far and how long until the driver reaches it. */
export interface UpcomingManeuver {
  /** Index into `route.maneuvers`. */
  index: number;
  maneuver: Maneuver;
  /** Along the route from the driver to where the maneuver begins, in meters. */
  distanceMeters: number;
  /** Driving time to where the maneuver begins, in seconds. */
  timeSeconds: number;
}

/**
 * The next maneuvers on the route, nearest first: what a guidance panel shows ("turn right in
 * 400 ft", then the turn after it). The first one is `progress.maneuverIndex`. Empty when the
 * route has no maneuvers.
 */
export function upcomingManeuvers(
  route: Route,
  progress: RouteProgress,
  limit = 2,
): UpcomingManeuver[] {
  const { maneuvers } = route;
  const first = progress.maneuverIndex;
  if (first < 0 || first >= maneuvers.length || limit <= 0) return [];

  // Time left on the stretch being driven: all the time left, less every later stretch.
  let later = 0;
  for (let k = first; k < maneuvers.length; k++) later += maneuvers[k]!.timeSeconds;
  let timeSeconds = Math.max(0, progress.remainingSeconds - later);
  let distanceMeters = Math.max(0, progress.distanceToManeuverMeters);

  const out: UpcomingManeuver[] = [];
  for (let k = first; k < maneuvers.length && out.length < limit; k++) {
    const maneuver = maneuvers[k]!;
    out.push({ index: k, maneuver, distanceMeters, timeSeconds });
    distanceMeters += Math.max(0, maneuver.lengthMeters);
    timeSeconds += Math.max(0, maneuver.timeSeconds);
  }
  return out;
}

export type DistanceUnit = 'feet' | 'miles' | 'meters' | 'kilometers';

/** A distance as a number and a unit, for displays that format the measurement themselves. */
export interface DisplayDistance {
  value: number;
  unit: DistanceUnit;
}

/**
 * The number and unit `formatDistance` would print, kept apart: feet in steps of 50 under a tenth
 * of a mile, then miles; meters in steps of 10 under a kilometer, then kilometers.
 */
export function displayDistance(meters: number, units: Units): DisplayDistance {
  const m = Number.isFinite(meters) && meters > 0 ? meters : 0;
  if (units === 'imperial') {
    const miles = m / METERS_PER_MILE;
    if (miles < 0.1) return { value: Math.round((m * FEET_PER_METER) / 50) * 50, unit: 'feet' };
    const tenths = Math.round(miles * 10) / 10;
    return { value: tenths < 10 ? tenths : Math.round(miles), unit: 'miles' };
  }
  const rounded = Math.round(m / 10) * 10;
  if (rounded < 1000) return { value: rounded, unit: 'meters' };
  const tenths = Math.round(m / 100) / 10;
  return { value: tenths < 10 ? tenths : Math.round(m / 1000), unit: 'kilometers' };
}
