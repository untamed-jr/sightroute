import {
  angleDiffDegrees,
  haversineMeters,
  normalizeDegrees,
  type Fix,
  type LatLng,
} from '@sightroute/core';

import { headingAlong, pointAlong, type RouteTrack } from './routeTrack';

/**
 * Where to draw the car between GPS fixes. GPS says where the car was about once a second; this
 * moves the marker smoothly from one fix to the next, along the route while on it and along the
 * course otherwise.
 *
 * For drawing only: guidance, camera alerts and rerouting use the fixes themselves.
 *
 * - The marker runs at the car's speed and closes in on the latest fix, so it never jumps.
 * - It never runs more than `PREDICT_MAX_SECONDS` past a fix, and brakes when the car does.
 * - It doesn't slide back over GPS noise: too far ahead, it slows down or waits. Only a real
 *   mistake (`REWIND_METERS`) takes it back.
 *
 * Pure: every function returns a new state and reads no clock.
 */

/** The marker runs at full speed for this long after a fix, the time to the next one... */
const PREDICT_SECONDS = 1;
/**
 * ...plus as long as the fix took to arrive, up to this: the next one will too, and slowing down
 * before it would make the marker pulse once a second...
 */
const DELIVERY_MAX_SECONDS = 0.3;
/** ...then it slows to a stop in this time if no other fix comes (a tunnel). */
const PREDICT_STOP_SECONDS = 0.4;
/** The furthest the marker ever runs past a fix, in seconds of driving at the fix's speed. */
export const PREDICT_MAX_SECONDS =
  PREDICT_SECONDS + DELIVERY_MAX_SECONDS + PREDICT_STOP_SECONDS / 2;

/** Below this speed the car is standing. */
const STANDING_MPS = 0.5;
/** A reported course is only trusted from this speed. */
const COURSE_MIN_MPS = 1;
/** How quickly the marker closes in on where the car is, in seconds. */
const CATCH_UP_SECONDS = 0.5;
/** How quickly a change of line (a reroute, leaving or joining the route) is glided over. */
const REJOIN_SECONDS = 0.3;
/** Further ahead of the car than this is a mistake, and is taken back. */
export const REWIND_METERS = 10;
/** Further off than this, the marker goes straight there: gliding would be a blur. */
export const TELEPORT_METERS = 300;
const ROUTE_TURN_SECONDS = 0.2;
const FREE_TURN_SECONDS = 0.4;
/** Fixes of a standing car within this distance of each other are noise. */
const STANDING_NOISE_METERS = 8;
const STANDING_NOISE_MAX_METERS = 20;
/** Hardest braking believed, in m/s². */
const MAX_BRAKING = 6;
/** Driving more than this many degrees off the route's direction isn't following it. */
const AGAINST_ROUTE_DEGREES = 120;
const AGAINST_ROUTE_MIN_MPS = 2;

/** Close enough to stop animating. */
const SETTLED_METERS = 0.1;
const SETTLED_DEGREES = 0.3;

const METERS_PER_DEGREE = 111_195;
const DEG = Math.PI / 180;

/** Meters east and north. */
interface Offset {
  x: number;
  y: number;
}

export interface MotionInput {
  /** The latest usable fix. */
  fix?: Fix;
  /** The route line, if there is one. */
  track?: RouteTrack | null;
  /** How far along the line the fix is. Missing when the fix isn't matched to it. */
  along?: number;
  /** The driver has left the route: draw the fix, not the line. */
  offRoute?: boolean;
  /** Last known course, held while standing. */
  heading?: number;
}

/** Where the car was at the latest fix, and how it was moving. */
interface Target {
  /** The fix's time, on the clock `stepMotion` is given. */
  at: number;
  fixTimestamp: number;
  point: LatLng;
  /** On the route: meters along it. */
  along?: number;
  speed: number;
  /** How long the marker may run at this speed. */
  fullSpeedSeconds: number;
  /** Braking, in m/s² (0 or less). */
  braking: number;
  course?: number;
  accuracy: number;
}

export interface MotionState {
  at: number;
  /** Where to draw the car; undefined before the first fix. */
  position?: LatLng;
  /** Which way to draw it, and to turn the map. Undefined until the car has moved. */
  heading?: number;
  /** The line being followed (also while off route). */
  track: RouteTrack | null;
  /** Meters along `track` where the part still to drive begins. */
  lineFrom: number;
  /** Nothing moves until the next fix. */
  settled: boolean;
  target?: Target;
  /** The marker's place on the line, or on the ground when off it, before `offset`. */
  along?: number;
  free?: LatLng;
  /** What is left of the last change of line, shrinking to nothing. */
  offset: Offset;
  /** Being taken back after running too far ahead. */
  rewinding: boolean;
}

export function createMotion(now = 0): MotionState {
  return {
    at: now,
    track: null,
    lineFrom: 0,
    settled: true,
    offset: { x: 0, y: 0 },
    rewinding: false,
  };
}

function offsetBetween(from: LatLng, to: LatLng): Offset {
  return {
    x: (to.lon - from.lon) * METERS_PER_DEGREE * Math.cos(from.lat * DEG),
    y: (to.lat - from.lat) * METERS_PER_DEGREE,
  };
}

function moved(from: LatLng, by: Offset): LatLng {
  if (by.x === 0 && by.y === 0) return from;
  return {
    lat: from.lat + by.y / METERS_PER_DEGREE,
    lon: from.lon + by.x / (METERS_PER_DEGREE * Math.cos(from.lat * DEG)),
  };
}

function known(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value);
}

/** The share of a gap closed in `dt` seconds. */
function share(dt: number, seconds: number): number {
  return 1 - Math.exp(-dt / seconds);
}

/** Turns from `from` toward `to` the short way round. */
function turnToward(from: number, to: number, part: number): number {
  const turn = ((to - from + 540) % 360) - 180;
  return normalizeDegrees(from + turn * part);
}

/** Meters driven `seconds` after a fix, as far as they can be guessed, and the speed then. */
export function predict(
  speed: number,
  braking: number,
  seconds: number,
  fullSpeedSeconds = PREDICT_SECONDS,
): { meters: number; speed: number } {
  const t = Math.max(0, seconds);
  // Past the prediction window the clock itself slows to a stop, so the marker does too.
  const over = Math.min(PREDICT_STOP_SECONDS, Math.max(0, t - fullSpeedSeconds));
  let effective = Math.min(t, fullSpeedSeconds) + over - (over * over) / (2 * PREDICT_STOP_SECONDS);
  const rate = 1 - over / PREDICT_STOP_SECONDS;
  if (braking < 0) effective = Math.min(effective, speed / -braking);
  return {
    meters: speed * effective + (braking * effective * effective) / 2,
    speed: Math.max(0, speed + braking * effective) * rate,
  };
}

/** The fix's speed; without one, the speed between the last two fixes, ignoring noise. */
function speedOf(fix: Fix, previous: Target | undefined): number {
  if (known(fix.speed) && fix.speed >= 0) return fix.speed;
  if (!previous) return 0;
  const seconds = (fix.timestamp - previous.fixTimestamp) / 1000;
  const meters = haversineMeters(previous.point, fix);
  if (!(seconds >= 0.3 && seconds <= 5) || meters < Math.max(3, previous.accuracy / 2)) return 0;
  return Math.min(60, meters / seconds);
}

function brakingOf(speed: number, fix: Fix, previous: Target | undefined): number {
  if (!previous || speed >= previous.speed) return 0;
  const seconds = (fix.timestamp - previous.fixTimestamp) / 1000;
  if (!(seconds >= 0.3 && seconds <= 2.5)) return 0;
  return Math.max(-MAX_BRAKING, (speed - previous.speed) / seconds);
}

/** Whether the fix puts the car on the line and driving along it. */
function follows(input: MotionInput, speed: number): boolean {
  const { track, along, fix } = input;
  if (!track || !known(along) || input.offRoute) return false;
  if (speed < AGAINST_ROUTE_MIN_MPS || !known(fix?.heading)) return true;
  return angleDiffDegrees(fix.heading, headingAlong(track, along)) <= AGAINST_ROUTE_DEGREES;
}

/**
 * Takes in a fix, a new route, or both, at `now` (ms). Call `stepMotion` for each frame after it.
 * The marker stays where it is; only where it is heading changes.
 */
export function withInput(state: MotionState, input: MotionInput, now: number): MotionState {
  const track = input.track ?? null;
  const newTrack = track !== state.track;
  const fix = input.fix;
  if (!fix) {
    return newTrack ? { ...state, track, lineFrom: 0, along: undefined, settled: false } : state;
  }

  const previous = state.target;
  // The same fix again, with a new route or off-route state: it still says the same about speed.
  const repeated = previous !== undefined && previous.fixTimestamp === fix.timestamp;
  const speed = repeated ? previous.speed : speedOf(fix, previous);
  const standing = speed < STANDING_MPS;
  const onRoute = follows(input, speed);
  // A fix older than a second, or from the future, has a clock that can't be compared with ours.
  const age = now - fix.timestamp;
  const delivery = age > 0 && age <= 1000 ? age : 0;
  const at = repeated ? previous.at : now - delivery;

  let along = onRoute ? Math.min(track!.length, Math.max(0, input.along!)) : undefined;
  let point: LatLng = { lat: fix.lat, lon: fix.lon };
  if (standing && previous && previous.speed === 0 && !newTrack) {
    // Parked, or at a light: GPS wanders a few meters, the car doesn't.
    const noise = Math.min(
      STANDING_NOISE_MAX_METERS,
      Math.max(STANDING_NOISE_METERS, fix.accuracy),
    );
    if (along !== undefined && previous.along !== undefined) {
      if (Math.abs(along - previous.along) < noise) along = previous.along;
    } else if (along === undefined && previous.along === undefined) {
      if (haversineMeters(point, previous.point) < noise) point = previous.point;
    }
  }

  const course =
    known(fix.heading) && (!known(fix.speed) || fix.speed >= COURSE_MIN_MPS)
      ? fix.heading
      : input.heading;
  const target: Target = {
    at,
    fixTimestamp: fix.timestamp,
    point,
    along,
    speed: standing ? 0 : speed,
    fullSpeedSeconds: repeated
      ? previous.fullSpeedSeconds
      : PREDICT_SECONDS + Math.min(DELIVERY_MAX_SECONDS, delivery / 1000),
    braking: standing ? 0 : repeated ? previous.braking : brakingOf(speed, fix, previous),
    course,
    accuracy: fix.accuracy,
  };

  // After standing still the last frame is long ago: that time wasn't spent moving.
  const lastFrame = state.settled ? now : state.at;
  const next: MotionState = { ...state, at: lastFrame, track, target, settled: false };
  if (newTrack) next.lineFrom = along ?? 0;
  if (!state.position) {
    // The first fix: straight there.
    next.at = now;
    next.position = along === undefined ? point : pointAlong(track!, along);
    next.along = along;
    next.free = along === undefined ? point : undefined;
    if (along !== undefined) next.lineFrom = along;
    next.heading = headingFor(next);
    return next;
  }

  // Changing between the line and the ground, or to another line: carry on from where the marker
  // is drawn and let the difference shrink.
  if (along !== undefined && (newTrack || state.along === undefined)) {
    next.along = along;
    next.free = undefined;
    next.offset = offsetBetween(pointAlong(track!, along), state.position);
    next.rewinding = false;
  } else if (along === undefined && (newTrack || state.along !== undefined || !state.free)) {
    next.along = undefined;
    next.free = state.position;
    next.offset = { x: 0, y: 0 };
    next.rewinding = false;
  }
  return next;
}

function headingFor(state: MotionState): number | undefined {
  const course = state.target?.course;
  // The car hasn't moved yet: it can face either way along the road.
  if (!known(course)) return undefined;
  return state.along !== undefined && state.track ? headingAlong(state.track, state.along) : course;
}

export interface StepOptions {
  /** Reduce Motion: corrections are made at once instead of gliding. */
  reduceMotion?: boolean;
}

/** Moves the marker on to `now` (ms). */
export function stepMotion(
  state: MotionState,
  now: number,
  { reduceMotion = false }: StepOptions = {},
): MotionState {
  const { target } = state;
  const dt = Math.max(0, now - state.at) / 1000;
  if (!target || !state.position) return { ...state, at: Math.max(now, state.at), settled: true };

  const { meters, speed } = predict(
    target.speed,
    target.braking,
    (now - target.at) / 1000,
    target.fullSpeedSeconds,
  );
  const catchUp = share(dt, CATCH_UP_SECONDS);
  const next: MotionState = { ...state, at: Math.max(now, state.at) };
  /** How far the marker still is from where it should be. */
  let left: number;

  if (state.along !== undefined && target.along !== undefined && state.track) {
    const goal = Math.min(state.track.length, target.along + meters);
    const gap = goal - state.along;
    const rewinding = gap < 0 && (gap < -REWIND_METERS || (state.rewinding && gap < -1));
    if (Math.abs(gap) > TELEPORT_METERS || (reduceMotion && Math.abs(gap) > REWIND_METERS)) {
      next.along = goal;
      next.offset = { x: 0, y: 0 };
      next.rewinding = false;
    } else {
      const rolled = state.along + (rewinding ? 0 : speed * dt);
      const drawn = rolled + (goal - rolled) * catchUp;
      next.along = rewinding ? drawn : Math.max(state.along, drawn);
      next.rewinding = rewinding;
    }
    left = goal - next.along;
    next.lineFrom = next.along;
  } else {
    const from = state.free ?? state.position;
    const course = target.course;
    const ahead: Offset = known(course)
      ? { x: Math.sin(course * DEG), y: Math.cos(course * DEG) }
      : { x: 0, y: 0 };
    const goal = moved(target.point, { x: ahead.x * meters, y: ahead.y * meters });
    const gap = offsetBetween(from, goal);
    const distance = Math.hypot(gap.x, gap.y);
    const gapAhead = gap.x * ahead.x + gap.y * ahead.y;
    const rewinding = gapAhead < -REWIND_METERS || (state.rewinding && gapAhead < -1);
    if (distance > TELEPORT_METERS || (reduceMotion && distance > REWIND_METERS)) {
      next.free = goal;
      next.offset = { x: 0, y: 0 };
      next.rewinding = false;
      left = 0;
    } else {
      const roll = rewinding || !known(course) ? 0 : speed * dt;
      const move: Offset = {
        x: ahead.x * roll + (gap.x - ahead.x * roll) * catchUp,
        y: ahead.y * roll + (gap.y - ahead.y * roll) * catchUp,
      };
      const forward = move.x * ahead.x + move.y * ahead.y;
      const held = forward < 0 && !rewinding;
      if (held) {
        // Wait for the car instead of sliding back; moving over to its lane is fine.
        move.x -= ahead.x * forward;
        move.y -= ahead.y * forward;
      }
      next.free = moved(from, move);
      next.rewinding = rewinding;
      const rest = offsetBetween(next.free, goal);
      const restAhead = rest.x * ahead.x + rest.y * ahead.y;
      // Waiting ahead of a standing car is settled.
      left =
        restAhead < 0 && !rewinding
          ? Math.hypot(rest.x - ahead.x * restAhead, rest.y - ahead.y * restAhead)
          : Math.hypot(rest.x, rest.y);
    }
  }

  const base = next.along !== undefined ? pointAlong(next.track!, next.along) : next.free!;
  const kept = reduceMotion ? 0 : 1 - share(dt, REJOIN_SECONDS);
  const offset = { x: next.offset.x * kept, y: next.offset.y * kept };
  const apart = Math.hypot(offset.x, offset.y);
  next.offset = apart > TELEPORT_METERS || apart < 0.01 ? { x: 0, y: 0 } : offset;
  next.position = moved(base, next.offset);

  const facing = headingFor(next);
  let turning = 0;
  if (facing !== undefined) {
    const seconds = next.along !== undefined ? ROUTE_TURN_SECONDS : FREE_TURN_SECONDS;
    next.heading =
      state.heading === undefined ? facing : turnToward(state.heading, facing, share(dt, seconds));
    turning = angleDiffDegrees(next.heading, facing);
    if (turning < SETTLED_DEGREES / 2) {
      next.heading = facing;
      turning = 0;
    }
  }

  next.settled =
    speed === 0 &&
    left < SETTLED_METERS &&
    (next.rewinding ? left > -SETTLED_METERS : true) &&
    Math.hypot(next.offset.x, next.offset.y) < SETTLED_METERS &&
    turning < SETTLED_DEGREES;
  return next;
}
