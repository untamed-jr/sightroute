import {
  displayDistance,
  upcomingManeuvers,
  type Maneuver,
  type ManeuverType,
  type Route,
  type RouteProgress,
  type Units,
} from '@sightroute/core';

import type { CarPlayGuidance, CarPlayManeuver } from '../../modules/carplay';
import { bannerManeuver } from '../nav/guidance';
import { tripTimes } from '../nav/tripTimes';

/** SF Symbols for each kind of maneuver. CarPlay draws them in its guidance panel. */
const SYMBOLS: Record<ManeuverType, string> = {
  depart: 'arrow.up',
  arrive: 'mappin.circle.fill',
  straight: 'arrow.up',
  slight_left: 'arrow.up.left',
  left: 'arrow.turn.up.left',
  sharp_left: 'arrow.turn.up.left',
  slight_right: 'arrow.up.right',
  right: 'arrow.turn.up.right',
  sharp_right: 'arrow.turn.up.right',
  uturn: 'arrow.uturn.down',
  merge: 'arrow.merge',
  ramp: 'arrow.up.right',
  exit: 'arrow.up.right',
  roundabout: 'arrow.triangle.2.circlepath',
  fork: 'arrow.triangle.branch',
  other: 'arrow.up',
};

export function maneuverSymbol(type: ManeuverType): string {
  return SYMBOLS[type];
}

/**
 * The instruction, longest first. CarPlay picks the longest that fits, so the second entry is
 * the street alone for narrow guidance panels. A panel is not a sentence: no period at the end.
 */
export function instructionVariants(maneuver: Maneuver): string[] {
  const full = maneuver.instruction.trim().replace(/\s*\.$/, '');
  const street = maneuver.streetNames[0]?.trim();
  const out = full ? [full] : [];
  if (street && street.length < full.length) out.push(street);
  return out.length > 0 ? out : [street ?? ''];
}

/** Guidance changes are sent when these change, so times are rounded to what a driver reads. */
const MANEUVER_TIME_STEP_SECONDS = 5;

function roundTo(seconds: number, step: number): number {
  return Math.max(0, Math.round(seconds / step) * step);
}

/**
 * What CarPlay's guidance panel shows for this point of the trip: the next maneuver with its
 * distance counting down, the one after it, and the trip's remaining distance and time.
 */
export function guidanceFor(
  route: Route,
  progress: RouteProgress,
  units: Units,
  /** A trip's stops (see `bannerManeuver`): each stop's arrival is titled with it, as on the phone. */
  tripStops: readonly { name: string }[] = [],
  nowMs: number = Date.now(),
): CarPlayGuidance {
  const maneuvers: CarPlayManeuver[] = upcomingManeuvers(route, progress, 2).map((u) => ({
    key: `${route.id}:${u.index}`,
    instructionVariants: instructionVariants(
      bannerManeuver(route, u.index, tripStops) ?? u.maneuver,
    ),
    symbol: maneuverSymbol(u.maneuver.type),
    distance: displayDistance(u.distanceMeters, units),
    timeSeconds: roundTo(u.timeSeconds, MANEUVER_TIME_STEP_SECONDS),
  }));
  return {
    maneuvers,
    trip: {
      distance: displayDistance(progress.remainingMeters, units),
      // CarPlay adds this to the clock for the arrival: the same minute as on the phone.
      timeSeconds: tripTimes(nowMs, progress.remainingSeconds).secondsLeft,
    },
  };
}
