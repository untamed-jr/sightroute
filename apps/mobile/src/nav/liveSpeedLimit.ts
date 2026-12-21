import {
  angleDiffDegrees,
  bearingDegrees,
  haversineMeters,
  projectToSegment,
  type Fix,
  type LatLng,
  type SpeedUnit,
} from '@sightroute/core';

import type { SpeedLimitAnswer, TracePoint } from '../api/relay';
import { isUsableFix } from './fix';

/**
 * The posted limit on whatever road the driver is on, when there is no route to read it from
 * (Drive mode, or off route until the new route arrives). It sends a short trace of recent fixes
 * to the relay's `/v1/speedlimit` (Geoapify Map Matching, 1 credit a request), and keeps the
 * answer while the driver stays on that road.
 *
 * The matched stretch may end at the driver's last fix rather than run on ahead (map matching
 * matches the trace, not the road beyond it), so an answer is held:
 * - while the driver is within {@link ON_STRETCH_METERS} of the stretch; and past it,
 * - until they turn: their heading is more than {@link TURN_DEGREES} off the stretch where it is
 *   nearest (its end, when it ends behind them), or the path bends that much over the last few
 *   trace points. A long bend past the end counts too, which costs a request, never accuracy; or
 * - until they have gone {@link holdMeters} past it: 3 km on a freeway, 1 km on a main road,
 *   500 m on a street. Limits change mostly at junctions, and a turn is caught on its own.
 *
 * Then the limit is hidden at once and asked for again: no limit rather than a stale one. It asks
 * at most once every {@link MIN_REQUEST_INTERVAL_MS}, never below {@link MIN_SPEED_MPS}, and
 * backs off after errors, a 429 and traces that match no road.
 */

/** Trace points are at least this far apart, so a trace covers about 100 m of road. */
export const TRACE_SPACING_METERS = 20;
/** Points kept and sent. The relay takes 2 to 8; Geoapify charges per 100. */
export const MAX_TRACE_POINTS = 6;
/** Fewest points to ask with: enough to tell the road and the way it goes. */
export const MIN_TRACE_POINTS = 3;
/** Never ask below this speed (about 10 mph): stopped, crawling or parking. */
export const MIN_SPEED_MPS = 4.5;
/** At most one request this often (3 a minute at most from one phone). */
export const MIN_REQUEST_INTERVAL_MS = 20_000;
/** Within this of the matched stretch, the driver is on that road. */
export const ON_STRETCH_METERS = 30;
/** A bend in the path sharper than this over the last few trace points is a turn. */
export const TURN_DEGREES = 45;
/** Segments compared for a turn: the latest against the ones before it, about 60 m back. */
const TURN_LOOKBACK_SEGMENTS = 3;
/** After a trace that matched no road (a car park, an unmapped road). */
export const NO_MATCH_BACKOFF_MS = 60_000;
/** After an error: doubling from this, up to the max. */
export const ERROR_BACKOFF_MS = 30_000;
export const MAX_ERROR_BACKOFF_MS = 5 * 60_000;
/** After a 429: the relay's Retry-After. */
export const RATE_LIMITED_BACKOFF_MS = 60_000;

/** How far past the matched stretch an answer is held, by Geoapify's `road_class`. */
export function holdMeters(roadClass: string | undefined): number {
  switch (roadClass) {
    case 'motorway':
    case 'trunk':
      return 3000;
    case 'primary':
    case 'secondary':
      return 1000;
    default:
      return 500;
  }
}

export interface LiveLimit {
  value: number;
  unit: SpeedUnit;
}

export interface LiveSpeedLimitDeps {
  request(trace: TracePoint[], signal: AbortSignal): Promise<SpeedLimitAnswer>;
  now(): number;
  /** Called when the limit to show changes. */
  onChange?(): void;
}

export interface LiveSpeedLimit {
  /**
   * Feeds a fix. `active` is whether a live limit is wanted right now (the sign is on and there is
   * no route to read it from); when false everything is cleared and any request cancelled.
   * `mayAsk` false pauses it while a speed-limit pack answers: it keeps its trace and follows a
   * held answer as usual, but sends nothing, so it can take over at once when the pack has no
   * answer.
   */
  update(fix: Fix, active: boolean, mayAsk?: boolean): void;
  /** The posted limit to show now, or null. */
  limit(): LiveLimit | null;
  /** Clears everything and cancels any request. */
  stop(): void;
}

interface Held {
  limit: LiveLimit | null;
  shape: LatLng[];
  hold: number;
  /** Meters travelled away from the stretch since the answer. */
  beyond: number;
  /** Trace points recorded after this time count toward a turn. */
  since: number;
}

function distanceToShape(p: LatLng, shape: readonly LatLng[]): number {
  if (shape.length === 0) return Number.POSITIVE_INFINITY;
  if (shape.length === 1) return haversineMeters(p, shape[0]!);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < shape.length; i++) {
    best = Math.min(best, projectToSegment(p, shape[i - 1]!, shape[i]!).distanceMeters);
  }
  return best;
}

/** Segments shorter than this give no reliable direction. */
const MIN_BEARING_SEGMENT_METERS = 5;

/** The direction of the stretch's segment nearest to `p` (of those long enough to have one). */
function roadBearingNear(shape: readonly LatLng[], p: LatLng): number | undefined {
  let best: number | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 1; i < shape.length; i++) {
    const a = shape[i - 1]!;
    const b = shape[i]!;
    if (haversineMeters(a, b) < MIN_BEARING_SEGMENT_METERS) continue;
    const d = projectToSegment(p, a, b).distanceMeters;
    if (d < bestDistance) {
      bestDistance = d;
      best = bearingDegrees(a, b);
    }
  }
  return best;
}

export function createLiveSpeedLimit(deps: LiveSpeedLimitDeps): LiveSpeedLimit {
  let ring: Fix[] = [];
  let held: Held | null = null;
  let inFlight: AbortController | null = null;
  let lastRequestAt = Number.NEGATIVE_INFINITY;
  let notBefore = Number.NEGATIVE_INFINITY;
  let errorBackoff = ERROR_BACKOFF_MS;
  let shown: LiveLimit | null = null;
  let lastFix: Fix | null = null;

  function publish(): void {
    const next = held?.limit ?? null;
    if (next?.value === shown?.value && next?.unit === shown?.unit) return;
    shown = next;
    deps.onChange?.();
  }

  function clear(): void {
    inFlight?.abort();
    inFlight = null;
    held = null;
    ring = [];
    lastFix = null;
    publish();
  }

  function record(fix: Fix): void {
    const last = ring[ring.length - 1];
    if (last && haversineMeters(last, fix) < TRACE_SPACING_METERS) return;
    ring.push(fix);
    if (ring.length > MAX_TRACE_POINTS) ring = ring.slice(-MAX_TRACE_POINTS);
  }

  /** Whether the path bent by more than a turn over the trace points recorded since `since`. */
  function turned(since: number): boolean {
    const recent = ring.filter((f) => f.timestamp >= since);
    if (recent.length < 3) return false;
    const n = recent.length;
    const latest = bearingDegrees(recent[n - 2]!, recent[n - 1]!);
    for (let k = 2; k <= Math.min(TURN_LOOKBACK_SEGMENTS + 1, n - 1); k++) {
      const earlier = bearingDegrees(recent[n - k - 1]!, recent[n - k]!);
      if (angleDiffDegrees(latest, earlier) > TURN_DEGREES) return true;
    }
    return false;
  }

  /**
   * Whether the driver's latest heading is off the way the stretch runs where it is nearest to
   * them (its end, when it ends behind them): a turn off it, however soon after the answer.
   */
  function leftBearing(shape: readonly LatLng[], at: LatLng): boolean {
    const n = ring.length;
    if (n < 2) return false;
    const road = roadBearingNear(shape, at);
    if (road === undefined) return false;
    return angleDiffDegrees(road, bearingDegrees(ring[n - 2]!, ring[n - 1]!)) > TURN_DEGREES;
  }

  /** Keeps or drops the held answer for this fix. */
  function follow(fix: Fix): void {
    if (!held) return;
    const onStretch = distanceToShape(fix, held.shape) <= ON_STRETCH_METERS;
    if (onStretch) return;
    if (lastFix) held.beyond += haversineMeters(lastFix, fix);
    if (held.beyond > held.hold || turned(held.since) || leftBearing(held.shape, fix)) {
      held = null;
    }
  }

  function maybeAsk(fix: Fix): void {
    const now = deps.now();
    if (held || inFlight) return;
    if (!(fix.speed !== undefined && fix.speed >= MIN_SPEED_MPS)) return;
    if (ring.length < MIN_TRACE_POINTS) return;
    if (now < notBefore || now - lastRequestAt < MIN_REQUEST_INTERVAL_MS) return;

    const first = ring[0]!.timestamp;
    const trace: TracePoint[] = ring.map((f) => {
      const p: TracePoint = { lat: f.lat, lon: f.lon, t: (f.timestamp - first) / 1000 };
      if (f.heading !== undefined) p.bearing = f.heading;
      return p;
    });
    const askedFrom = ring[ring.length - 1]!.timestamp;
    const controller = new AbortController();
    inFlight = controller;
    lastRequestAt = now;
    deps.request(trace, controller.signal).then(
      (answer) => {
        if (inFlight !== controller) return;
        inFlight = null;
        errorBackoff = ERROR_BACKOFF_MS;
        if (!answer.shape || answer.shape.length === 0) {
          notBefore = deps.now() + NO_MATCH_BACKOFF_MS;
          return;
        }
        // The driver has moved on while the answer came: it must still be their road.
        const at = lastFix;
        const elapsed = Math.max(0, deps.now() - now) / 1000;
        const slack = ON_STRETCH_METERS + (at?.speed ?? 0) * elapsed;
        const off = at ? distanceToShape(at, answer.shape) : Number.POSITIVE_INFINITY;
        if (
          off > ON_STRETCH_METERS &&
          (off > slack || (at !== null && leftBearing(answer.shape, at)))
        )
          return;
        held = {
          limit: answer.limit,
          shape: answer.shape,
          hold: holdMeters(answer.roadClass),
          beyond: 0,
          since: askedFrom,
        };
        publish();
      },
      (err: unknown) => {
        if (inFlight !== controller) return;
        inFlight = null;
        const status = (err as { status?: unknown } | null)?.status;
        const wait =
          status === 429 ? Math.max(RATE_LIMITED_BACKOFF_MS, errorBackoff) : errorBackoff;
        notBefore = deps.now() + wait;
        errorBackoff = Math.min(errorBackoff * 2, MAX_ERROR_BACKOFF_MS);
      },
    );
  }

  return {
    update(fix, active, mayAsk = true) {
      if (!active) {
        if (held || inFlight || ring.length > 0) clear();
        return;
      }
      if (!isUsableFix(fix)) return;
      record(fix);
      follow(fix);
      lastFix = fix;
      if (mayAsk) maybeAsk(fix);
      publish();
    },
    limit: () => held?.limit ?? null,
    stop: clear,
  };
}
