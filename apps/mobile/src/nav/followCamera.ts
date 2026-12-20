import { isValidSpeed, type ManeuverType } from '@sightroute/core';

/**
 * The trip map's follow zoom: wider at speed so more road ahead is visible, closer in town, and
 * closer still as a turn comes up. Pure, so it is shared by the phone's trip map and CarPlay and
 * tested on its own.
 */

/** Zoom at or below `TOWN_SPEED_MPS` (about 20 mph). */
export const FOLLOW_ZOOM_TOWN = 17;
/** Zoom at or above `HIGHWAY_SPEED_MPS` (about 65 mph). */
export const FOLLOW_ZOOM_HIGHWAY = 15;
export const TOWN_SPEED_MPS = 9;
export const HIGHWAY_SPEED_MPS = 29;
/** A turn this close starts pulling the map in. */
export const TURN_ZOOM_DISTANCE_METERS = 300;
/** How close the map gets at a turn. */
export const FOLLOW_ZOOM_TURN = 17.75;
/** Fastest zoom change between fixes, in zoom levels per second, so the map never pumps. */
export const MAX_ZOOM_RATE_PER_SECOND = 0.6;
/** Reduce Motion: zoom moves in whole steps of this size, so it changes rarely. */
export const REDUCED_ZOOM_STEP = 1;
/**
 * Reduce Motion: how far past the halfway point between two steps the speed zoom must go before
 * the map changes step, so speed jitter near a boundary can't flip it back and forth.
 */
export const REDUCED_ZOOM_HYSTERESIS = 0.25;

/** Maneuvers that don't need a closer look: carrying on, or the start of the trip. */
const NO_TURN_ZOOM: ReadonlySet<ManeuverType> = new Set(['straight', 'depart', 'other']);

export interface FollowZoomInput {
  /** Ground speed in m/s; unknown (undefined, negative, NaN) counts as town speed. */
  speedMps?: number;
  /** Distance to the upcoming maneuver, in meters. */
  distanceToManeuverMeters?: number;
  /** The upcoming maneuver's type. */
  maneuverType?: ManeuverType;
  /** Reduce Motion: no turn zoom, and coarse steps only. */
  reduceMotion?: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Smooth 0..1 ramp, flat at both ends. */
function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** The zoom for a speed alone: continuous between the town and highway zooms. */
export function speedZoom(speedMps: number | undefined): number {
  if (!isValidSpeed(speedMps)) return FOLLOW_ZOOM_TOWN;
  const t = (speedMps - TOWN_SPEED_MPS) / (HIGHWAY_SPEED_MPS - TOWN_SPEED_MPS);
  return FOLLOW_ZOOM_TOWN + (FOLLOW_ZOOM_HIGHWAY - FOLLOW_ZOOM_TOWN) * smoothstep(t);
}

/**
 * The zoom the map should head for. Within `TURN_ZOOM_DISTANCE_METERS` of a turn it eases from
 * the speed zoom toward `FOLLOW_ZOOM_TURN`; once the turn is behind (the next maneuver is far
 * away) it is back to the speed zoom. With Reduce Motion, only the speed zoom, in whole steps.
 */
export function followZoom(input: FollowZoomInput): number {
  const base = speedZoom(input.speedMps);
  if (input.reduceMotion) {
    return Math.round(base / REDUCED_ZOOM_STEP) * REDUCED_ZOOM_STEP;
  }
  const d = input.distanceToManeuverMeters;
  const type = input.maneuverType;
  if (
    d === undefined ||
    !Number.isFinite(d) ||
    d < 0 ||
    d >= TURN_ZOOM_DISTANCE_METERS ||
    !type ||
    NO_TURN_ZOOM.has(type)
  ) {
    return base;
  }
  const closeness = smoothstep(1 - d / TURN_ZOOM_DISTANCE_METERS);
  return base + (Math.max(base, FOLLOW_ZOOM_TURN) - base) * closeness;
}

/**
 * Moves the zoom from `previous` toward `target`, by at most `MAX_ZOOM_RATE_PER_SECOND` for the
 * time since the last step, so a sudden speed change or a reroute doesn't jolt the map. The first
 * call (no previous zoom) and Reduce Motion go straight to the target. Rounded to 0.05, so tiny
 * changes don't move the map at all.
 */
export function stepZoom(
  previous: number | undefined,
  target: number,
  elapsedMs: number,
  reduceMotion = false,
): number {
  if (previous === undefined || !Number.isFinite(previous) || reduceMotion) return target;
  const maxStep = MAX_ZOOM_RATE_PER_SECOND * clamp(elapsedMs / 1000, 0, 2);
  const next = previous + clamp(target - previous, -maxStep, maxStep);
  return Math.round(next * 20) / 20;
}

export interface ZoomFollower {
  /** The zoom for this moment, stepped toward `followZoom(input)` from the last call. */
  next(input: FollowZoomInput, nowMs: number): number;
}

/** Remembers the last zoom of one map, so each fix eases from where the map is. */
export function createZoomFollower(): ZoomFollower {
  let last: { zoom: number; at: number } | null = null;
  return {
    next(input, nowMs) {
      let target = followZoom(input);
      if (input.reduceMotion && last && Number.isInteger(last.zoom / REDUCED_ZOOM_STEP)) {
        // Stay on the current step until the speed zoom is clearly nearer another one.
        const away = Math.abs(speedZoom(input.speedMps) - last.zoom);
        if (away < REDUCED_ZOOM_STEP / 2 + REDUCED_ZOOM_HYSTERESIS) target = last.zoom;
      }
      const zoom = stepZoom(last?.zoom, target, last ? nowMs - last.at : 0, input.reduceMotion);
      last = { zoom, at: nowMs };
      return zoom;
    },
  };
}
