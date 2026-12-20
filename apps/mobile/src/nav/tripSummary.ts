import {
  CAMERA_TYPES,
  camerasOnRoute,
  formatDistance,
  formatDuration,
  haversineMeters,
  type CameraIndex,
  type CameraType,
  type Fix,
  type Route,
  type RouteCameraHit,
  type RouteProgress,
  type Units,
} from '@sightroute/core';

import { drivingStrings } from '../i18n/driving';
import { isUsableFix } from './fix';

/**
 * The short card shown when a trip ends: how long it took, how far, and the cameras passed on
 * the way. Worked out on the phone as the trip goes, shown once and never stored.
 */
export interface TripSummary {
  outcome: 'arrived' | 'ended';
  mode: 'route' | 'drive';
  destinationName?: string;
  durationSeconds: number;
  distanceMeters: number;
  /** Cameras passed on the route, by type; deduplicated by camera. Route mode only. */
  passed: Record<CameraType, number>;
  /** For a trip planned with Privacy route on: what was near the fastest route. */
  privacy?: { baselineCameraCount: number; avoidTypes: readonly CameraType[] };
}

/** What the trip was planned with, read when it starts (arrival clears the plan). */
export interface TripPlanInfo {
  mode: 'route' | 'drive';
  destinationName?: string;
  /** Set for a trip planned with Privacy route on. */
  privacy?: { baselineCameraCount: number; avoidTypes: readonly CameraType[] };
}

/** The parts of a trip snapshot the tracker reads. */
export interface TripTrackerInput {
  route?: Route;
  progress?: RouteProgress;
  fix?: Fix;
  offRoute: boolean;
}

/**
 * A camera this far behind where the driver joined a route still counts as passed when they
 * drive by it: a camera at the very start of the trip.
 */
const JOIN_TOLERANCE_METERS = 25;
/** A jump between two fixes longer than this is a GPS glitch, not driving. */
const MAX_FIX_STEP_METERS = 1000;

export interface TripTracker {
  /** Feed each new trip snapshot. The same fix fed twice counts once. */
  update(input: TripTrackerInput, index: CameraIndex | null): void;
  finish(outcome: 'arrived' | 'ended', nowMs: number): TripSummary;
}

function zeroCounts(): Record<CameraType, number> {
  return { alpr: 0, speed: 0, red_light: 0 };
}

/**
 * Counts the cameras actually passed: those on the route being driven, by the planner's test
 * (`camerasOnRoute`: within 25 m and facing the road; any type, whatever the alert settings), so
 * the count matches the route preview's. A camera counts once the driver's position
 * along that route is past the camera's. Off the route nothing is counted. After a reroute,
 * cameras on the new route behind the point where the driver joined it are not counted.
 * Distance is the sum of steps between usable fixes.
 */
export function createTripTracker(plan: TripPlanInfo, startedAtMs: number): TripTracker {
  const passed = new Map<string, CameraType>();
  let hitsFor: { route: Route; index: CameraIndex; hits: RouteCameraHit[] } | null = null;
  let joined: { route: Route; along: number } | null = null;
  let lastFix: Fix | undefined;
  let distanceMeters = 0;

  const hits = (route: Route, index: CameraIndex): RouteCameraHit[] => {
    if (!hitsFor || hitsFor.route !== route || hitsFor.index !== index) {
      hitsFor = {
        route,
        index,
        // The planner's own test (25 m, facing the road), so "you passed" is counted the same
        // way as the route preview's and the fastest route's camera counts.
        hits: camerasOnRoute(route.shape, index, { types: [...CAMERA_TYPES] }),
      };
    }
    return hitsFor.hits;
  };

  return {
    update(input, index) {
      const { fix } = input;
      if (fix && fix !== lastFix && isUsableFix(fix)) {
        if (lastFix) {
          const step = haversineMeters(lastFix, fix);
          if (step <= MAX_FIX_STEP_METERS) distanceMeters += step;
        }
        lastFix = fix;
      }

      const { route, progress } = input;
      if (!route || !progress || input.offRoute || !index) return;
      if (!joined || joined.route !== route) {
        joined = { route, along: progress.distanceAlongMeters };
      }
      const from = joined.along - JOIN_TOLERANCE_METERS;
      for (const hit of hits(route, index)) {
        if (hit.distanceAlongMeters > progress.distanceAlongMeters) break;
        if (hit.distanceAlongMeters >= from) passed.set(hit.camera.id, hit.camera.type);
      }
    },

    finish(outcome, nowMs) {
      const counts = zeroCounts();
      for (const type of passed.values()) counts[type]++;
      const summary: TripSummary = {
        outcome,
        mode: plan.mode,
        durationSeconds: Math.max(0, Math.round((nowMs - startedAtMs) / 1000)),
        distanceMeters: Math.round(distanceMeters),
        passed: counts,
      };
      if (plan.destinationName) summary.destinationName = plan.destinationName;
      if (plan.mode === 'route' && plan.privacy) summary.privacy = plan.privacy;
      return summary;
    },
  };
}

export interface TripSummaryText {
  title: string;
  destination?: string;
  stats: string;
  /** The camera sentence; absent in Drive mode, which has no route to count along. */
  cameras?: string;
}

function noun(type: CameraType | 'cameras', count: number): string {
  const [one, many] = drivingStrings.summary.what[type];
  return count === 1 ? one : many;
}

/**
 * The card's text:
 * - Privacy trip: "9 plate readers were near the fastest route; you passed 0." ("cameras" when
 *   speed and red-light cameras were avoided too, counting those types);
 * - other trips: "You passed 3 plate readers."
 */
export function tripSummaryText(summary: TripSummary, units: Units): TripSummaryText {
  const t = drivingStrings.summary;
  const title =
    summary.mode === 'drive'
      ? t.driveEndedTitle
      : summary.outcome === 'arrived'
        ? t.arrivedTitle
        : t.endedTitle;
  const text: TripSummaryText = {
    title,
    stats: t.stats(
      formatDuration(summary.durationSeconds),
      formatDistance(summary.distanceMeters, units),
    ),
  };
  if (summary.destinationName) text.destination = t.destination(summary.destinationName);
  if (summary.mode !== 'route') return text;

  const privacy = summary.privacy;
  if (privacy) {
    const types = privacy.avoidTypes;
    const onlyAlpr = types.length === 1 && types[0] === 'alpr';
    const passedOfTypes = types.reduce((n, type) => n + summary.passed[type], 0);
    const what = onlyAlpr
      ? noun('alpr', privacy.baselineCameraCount)
      : noun('cameras', privacy.baselineCameraCount);
    text.cameras = t.avoided(privacy.baselineCameraCount, passedOfTypes, what);
  } else {
    text.cameras = t.passed(summary.passed.alpr, noun('alpr', summary.passed.alpr));
  }
  return text;
}
