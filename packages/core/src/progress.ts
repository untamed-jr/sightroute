import { cumulativeDistances, haversineMeters, projectToSegment } from './geo';
import type { LatLng, Route } from './types';

export interface RouteProgress {
  /** Index of the shape point that starts the segment the position snapped to. */
  shapeIndex: number;
  /** The position snapped onto the route line. */
  snapped: LatLng;
  /** Distance from the raw position to the route line, in meters. */
  offsetMeters: number;
  /** Distance from the route start to `snapped`, measured along the shape, in meters. */
  distanceAlongMeters: number;
  /** Distance left to the destination, scaled to the route's reported total, in meters. */
  remainingMeters: number;
  /** Time left, from the maneuvers' own times (or the route duration if there are none). */
  remainingSeconds: number;
  /**
   * Index into `route.maneuvers` of the UPCOMING maneuver, the next one the driver has to perform
   * (what the guidance banner shows). At the start this is 1 (the first turn after "depart"); on
   * the final stretch it is the "arrive" maneuver. -1 when the route has no maneuvers.
   */
  maneuverIndex: number;
  /** Distance along the shape from `snapped` to where the upcoming maneuver begins, in meters. */
  distanceToManeuverMeters: number;
}

/** How far ahead of the hint to search, and how far behind (for GPS lag), in meters. */
const HINT_AHEAD_METERS = 2000;
const HINT_BEHIND_METERS = 200;
/** A hinted match further than this from the line triggers a search of the whole route. */
const HINT_MAX_OFFSET_METERS = 100;
/**
 * The driver is expected on the hinted segment or within this distance past its end. A segment
 * elsewhere in the search window (behind, or further ahead) only wins when it is at least
 * `HINT_JUMP_MARGIN_METERS` nearer, so GPS noise can't move the match to another pass of the route
 * (the opposite carriageway before or after a U-turn, a loop ramp crossing itself).
 */
const HINT_CONTINUE_METERS = 150;
const HINT_JUMP_MARGIN_METERS = 25;

const cumCache = new WeakMap<LatLng[], number[]>();
function cumulative(shape: LatLng[]): number[] {
  let cum = cumCache.get(shape);
  if (!cum) {
    cum = cumulativeDistances(shape);
    cumCache.set(shape, cum);
  }
  return cum;
}

interface Match {
  i: number;
  t: number;
  point: LatLng;
  d: number;
}

function bestInRange(shape: LatLng[], p: LatLng, from: number, to: number): Match | null {
  let best: Match | null = null;
  for (let i = from; i <= to; i++) {
    const r = projectToSegment(p, shape[i]!, shape[i + 1]!);
    if (!best || r.distanceMeters < best.d) {
      best = { i, t: r.t, point: r.point, d: r.distanceMeters };
    }
  }
  return best;
}

/**
 * Like `bestInRange`, but prefers continuity: walking forward from `from`, returns the first
 * segment that is a local minimum of the offset (the next segment is no nearer) and within
 * `HINT_JUMP_MARGIN_METERS` of the range's best. Where the route doubles back inside the range,
 * this keeps the earlier pass rather than whichever side GPS noise favors.
 */
function firstNearMinimum(shape: LatLng[], p: LatLng, from: number, to: number): Match | null {
  const matches: Match[] = [];
  let bestD = Infinity;
  for (let i = from; i <= to; i++) {
    const r = projectToSegment(p, shape[i]!, shape[i + 1]!);
    matches.push({ i, t: r.t, point: r.point, d: r.distanceMeters });
    if (r.distanceMeters < bestD) bestD = r.distanceMeters;
  }
  for (let k = 0; k < matches.length; k++) {
    const m = matches[k]!;
    const next = matches[k + 1];
    if (m.d <= bestD + HINT_JUMP_MARGIN_METERS && (!next || !(next.d < m.d))) return m;
  }
  return matches[0] ?? null;
}

/**
 * Snaps a position onto the route and works out progress along it.
 *
 * Pass the previous `shapeIndex` as `hintIndex` on each fix: the search then runs from a little
 * behind the hint to 2 km ahead, which keeps the per-fix cost small. Within that window the match
 * moves forward from the hinted segment through the 150 m after it, and only goes elsewhere when
 * another segment is at least 25 m nearer, which keeps out-and-back or looping routes on the right
 * pass. If the hinted match is more than
 * 100 m off the line, the whole route is searched.
 *
 * Without a hint the nearest segment of the whole route wins, which is ambiguous where the route
 * passes the same place twice (a round trip ends where it starts). Pass 0 for the first fix on a
 * new route.
 */
export function snapToRoute(route: Route, p: LatLng, hintIndex?: number): RouteProgress {
  const { shape, maneuvers } = route;
  if (shape.length === 0) throw new TypeError('Route has no shape');
  const cum = cumulative(shape);
  const shapeTotal = cum[cum.length - 1]!;

  let match: Match;
  if (shape.length === 1) {
    match = { i: 0, t: 0, point: shape[0]!, d: haversineMeters(p, shape[0]!) };
  } else {
    const lastSeg = shape.length - 2;
    let found: Match | null = null;
    if (hintIndex !== undefined && Number.isFinite(hintIndex)) {
      const hint = Math.min(lastSeg, Math.max(0, Math.floor(hintIndex)));
      let from = hint;
      while (from > 0 && cum[hint]! - cum[from]! < HINT_BEHIND_METERS) from--;
      let to = hint;
      while (to < lastSeg && cum[to]! - cum[hint]! < HINT_AHEAD_METERS) to++;
      let near = hint;
      while (near < to && cum[near + 1]! - cum[hint + 1]! < HINT_CONTINUE_METERS) near++;
      found = firstNearMinimum(shape, p, hint, near);
      for (const other of [
        bestInRange(shape, p, from, hint - 1),
        bestInRange(shape, p, near + 1, to),
      ]) {
        if (other && found && other.d + HINT_JUMP_MARGIN_METERS < found.d) found = other;
      }
      if (found && found.d > HINT_MAX_OFFSET_METERS) found = null;
    }
    match = found ?? bestInRange(shape, p, 0, lastSeg)!;
  }

  const segLen = match.i + 1 < cum.length ? cum[match.i + 1]! - cum[match.i]! : 0;
  const along = cum[match.i]! + match.t * segLen;
  const remainingShape = Math.max(0, shapeTotal - along);
  const remainingMeters =
    route.distanceMeters > 0 && shapeTotal > 0
      ? (route.distanceMeters * remainingShape) / shapeTotal
      : remainingShape;

  let maneuverIndex = -1;
  let distanceToManeuverMeters = remainingShape;
  let remainingSeconds = shapeTotal > 0 ? (route.durationSeconds * remainingShape) / shapeTotal : 0;

  if (maneuvers.length > 0) {
    // Current maneuver: the last one that begins at or before our position along the route.
    let current = 0;
    for (let k = 1; k < maneuvers.length; k++) {
      const begin = Math.min(maneuvers[k]!.beginShapeIndex, cum.length - 1);
      if (cum[begin]! <= along + 1e-6) current = k;
      else break;
    }
    // At the very end the "arrive" maneuver is both current and upcoming.
    maneuverIndex = Math.min(current + 1, maneuvers.length - 1);
    const upcomingBegin = Math.min(maneuvers[maneuverIndex]!.beginShapeIndex, cum.length - 1);
    distanceToManeuverMeters = Math.max(0, cum[upcomingBegin]! - along);

    const cur = maneuvers[current]!;
    const curBegin = cum[Math.min(cur.beginShapeIndex, cum.length - 1)]!;
    const curEnd = cum[Math.min(cur.endShapeIndex, cum.length - 1)]!;
    const curLen = curEnd - curBegin;
    const leftInCurrent = curLen > 0 ? (cur.timeSeconds * Math.max(0, curEnd - along)) / curLen : 0;
    remainingSeconds = leftInCurrent;
    for (let k = current + 1; k < maneuvers.length; k++) {
      remainingSeconds += maneuvers[k]!.timeSeconds;
    }
  }

  return {
    shapeIndex: match.i,
    snapped: match.point,
    offsetMeters: match.d,
    distanceAlongMeters: along,
    remainingMeters,
    remainingSeconds,
    maneuverIndex,
    distanceToManeuverMeters,
  };
}

/** Where the driver is on a route with stops: the leg being driven and how far to its stop. */
export interface LegProgress {
  /** Index into `route.legs`. */
  legIndex: number;
  /**
   * Along the shape from the snapped position to the end of the leg, in meters: negative once
   * the driver is past it (a stop driven by).
   */
  metersToLegEnd: number;
}

/**
 * Progress towards the end of leg `legIndex` (the stop the driver is heading for). Legs are taken
 * in order by the caller rather than from the position alone, so a route that passes a later stop
 * early never skips one. Null when the route has no legs or no such leg.
 */
export function legProgress(
  route: Route,
  progress: RouteProgress,
  legIndex: number,
): LegProgress | null {
  const leg = route.legs?.[legIndex];
  if (!leg || route.shape.length === 0) return null;
  const cum = cumulative(route.shape);
  const end = cum[Math.min(Math.max(0, leg.endShapeIndex), cum.length - 1)]!;
  return { legIndex, metersToLegEnd: end - progress.distanceAlongMeters };
}

/**
 * Off-route detector. Returns true once the snapped offset has exceeded
 * `thresholdMeters + accuracy` on `consecutive` fixes in a row, and keeps returning true while the
 * driver stays off the route. Any on-route fix resets the count, so a single noisy fix never
 * triggers a reroute. Create a new detector for each new route.
 */
export function createOffRouteDetector(
  opts: { thresholdMeters?: number; consecutive?: number } = {},
): (progress: RouteProgress, accuracyMeters: number) => boolean {
  const threshold = opts.thresholdMeters ?? 40;
  const needed = Math.max(1, opts.consecutive ?? 2);
  let count = 0;
  return (progress, accuracyMeters) => {
    const accuracy = Number.isFinite(accuracyMeters) && accuracyMeters > 0 ? accuracyMeters : 0;
    if (progress.offsetMeters > threshold + accuracy) count++;
    else count = 0;
    return count >= needed;
  };
}
