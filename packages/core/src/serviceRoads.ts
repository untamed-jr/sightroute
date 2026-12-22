import { bearingDegrees, angleDiffDegrees, haversineMeters } from './geo';
import type { LatLng, Route } from './types';

/**
 * Finds the alleys, driveways and parking aisles ("service roads") a route uses where it should
 * be on a street, and the points to avoid to get it off them. Works from `Route.serviceRoads`,
 * so a route whose provider gave no road classes is left alone.
 */

/** A service stretch at the start or end of a leg is fine up to this long: about one block. */
const TERMINAL_OK_METERS = 150;
/** One in the middle of a leg is a shortcut from this length; shorter ones are map connectors. */
const SHORTCUT_METERS = 60;
/** The part of a stretch at a leg's start or end that is always needed to get out or in. */
const TERMINAL_FREE_METERS = 60;
/** A stretch this close to a leg's start or end counts as touching it (GPS snapping). */
const TOUCHES_METERS = 15;
/** Most avoid points for one request, and the least distance between two of them. */
const MAX_POINTS = 12;
const POINT_SPACING_METERS = 50;
/** Pieces shorter than this are skipped: a point there could snap to the cross street. */
const MIN_PIECE_METERS = 12;
/** A long straight segment gets a point about this often. */
const MAX_PIECE_METERS = 120;

/** The most a route may take longer to stay off service roads. */
const MAX_EXTRA_SECONDS = 120;
const BASE_EXTRA_SECONDS = 30;
const EXTRA_SECONDS_PER_METER = 0.3;
/** Less than this saved is not a real improvement. */
const MIN_SAVED_METERS = 60;

interface Stretch {
  begin: number;
  end: number;
  meters: number;
  atStart: boolean;
  atEnd: boolean;
}

/**
 * How avoid points are placed on a stretch at a leg's start or end:
 * - `next_street`: only on segments that begin after the free part, so the segment leading to the
 *   first cross street past it stays open. A route's line has a point at every intersection, so
 *   the middle of a segment is never at one;
 * - `next_block`: anywhere past a whole long block, for when the first way closed the only way out.
 */
export type ServiceAvoidance = 'next_street' | 'next_block';
const NEXT_BLOCK_METERS = 200;

function lengthOf(shape: LatLng[], begin: number, end: number): number {
  let meters = 0;
  for (let i = begin; i < end; i++) meters += haversineMeters(shape[i]!, shape[i + 1]!);
  return meters;
}

function stretchesOf(route: Route): Stretch[] {
  const { shape } = route;
  const legEnds = route.legs?.map((l) => l.endShapeIndex) ?? [shape.length - 1];
  const out: Stretch[] = [];
  let legBegin = 0;
  for (const legEnd of legEnds) {
    for (const span of route.serviceRoads ?? []) {
      const begin = Math.max(span.beginShapeIndex, legBegin);
      const end = Math.min(span.endShapeIndex, legEnd);
      if (end <= begin) continue;
      // A ramp between a highway and a service road can carry the service road's class.
      const maneuver = route.maneuvers.find(
        (m) => m.beginShapeIndex <= begin && begin < m.endShapeIndex,
      );
      if (maneuver && ['ramp', 'exit', 'merge'].includes(maneuver.type)) continue;
      out.push({
        begin,
        end,
        meters: lengthOf(shape, begin, end),
        atStart: lengthOf(shape, legBegin, begin) <= TOUCHES_METERS,
        atEnd: lengthOf(shape, end, legEnd) <= TOUCHES_METERS,
      });
    }
    legBegin = legEnd;
  }
  return out;
}

const terminals = (s: Stretch): number => Number(s.atStart) + Number(s.atEnd);

function isTooLong(s: Stretch): boolean {
  const ends = terminals(s);
  return ends === 0 ? s.meters >= SHORTCUT_METERS : s.meters > ends * TERMINAL_OK_METERS;
}

/** Meters on service roads beyond what leaving each start and reaching each end needs. */
function excessMeters(route: Route): number {
  return stretchesOf(route).reduce(
    (sum, s) => sum + Math.max(0, s.meters - terminals(s) * TERMINAL_FREE_METERS),
    0,
  );
}

/**
 * Points on the service roads `route` should not be using, at most {@link MAX_POINTS}. Empty when
 * there are none, the road classes are unknown, or no point is possible.
 */
export function serviceAvoidPoints(route: Route, how: ServiceAvoidance): LatLng[] {
  const { shape } = route;
  const points: LatLng[] = [];
  for (const s of stretchesOf(route)) {
    if (!isTooLong(s)) continue;
    const clip = how === 'next_block';
    const free = clip ? NEXT_BLOCK_METERS : TERMINAL_FREE_METERS;
    const from = s.atStart ? free : 0;
    const to = s.meters - (s.atEnd ? free : 0);
    const own: { at: number; point: LatLng }[] = [];
    let along = 0;
    for (let i = s.begin; i < s.end; i++) {
      const a = shape[i]!;
      const b = shape[i + 1]!;
      const length = haversineMeters(a, b);
      const start = clip ? Math.max(along, from) : along;
      const stop = clip ? Math.min(along + length, to) : along + length;
      if (start >= from && stop <= to && stop - start >= MIN_PIECE_METERS) {
        const pieces = Math.ceil((stop - start) / MAX_PIECE_METERS);
        for (let k = 0; k < pieces; k++) {
          const at = start + ((k + 0.5) * (stop - start)) / pieces;
          const t = (at - along) / length;
          own.push({
            at,
            point: { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t },
          });
        }
      }
      along += length;
    }
    // Thinned from the leg's own end of the stretch, so the point nearest to it always stays.
    if (s.atEnd && !s.atStart) own.reverse();
    let last: number | undefined;
    for (const { at, point } of own) {
      if (last !== undefined && Math.abs(at - last) < POINT_SPACING_METERS) continue;
      last = at;
      points.push(point);
    }
  }
  if (points.length <= MAX_POINTS) return points;
  return Array.from(
    { length: MAX_POINTS },
    (_, i) => points[Math.round((i * (points.length - 1)) / (MAX_POINTS - 1))]!,
  );
}

function startBearing(route: Route): number | undefined {
  const a = route.shape[0];
  const b = a && route.shape.find((p) => haversineMeters(a, p) >= 5);
  return a && b ? bearingDegrees(a, b) : undefined;
}

const uturns = (r: Route): number => r.maneuvers.filter((m) => m.type === 'uturn').length;

/**
 * Whether `next`, asked for with avoid points on `current`'s service roads, is the better route:
 * clearly less on service roads, at most 2 minutes longer (less for a small gain), and with no
 * U-turn the current one doesn't have, including one to leave against `heading`, the way the car
 * is going. False when `next` came without road classes: then nothing shows it is better.
 */
export function isBetterOffService(current: Route, next: Route, heading?: number): boolean {
  if (!next.serviceRoads) return false;
  const saved = excessMeters(current) - excessMeters(next);
  if (saved < MIN_SAVED_METERS) return false;
  const allowed = Math.min(MAX_EXTRA_SECONDS, BASE_EXTRA_SECONDS + saved * EXTRA_SECONDS_PER_METER);
  if (next.durationSeconds - current.durationSeconds > allowed) return false;
  if (uturns(next) > uturns(current)) return false;
  if (heading === undefined) return true;
  const against = (r: Route): boolean => {
    const bearing = startBearing(r);
    return bearing !== undefined && angleDiffDegrees(bearing, heading) > 90;
  };
  return !against(next) || against(current);
}
