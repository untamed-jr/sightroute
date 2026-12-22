import { projectToSegment } from './geo';
import { encodePolyline } from './polyline';
import { camerasOnRoute, type RouteCameraHit } from './match';
import { isBetterOffService, serviceAvoidPoints, type ServiceAvoidance } from './serviceRoads';
import type { CameraIndex } from './spatial';
import type { CameraType, LatLng, Route, RouteProvider, RouteRequest } from './types';
import { ValhallaError } from './valhalla';

export interface ScoredRoute extends Route {
  /** Hits of the plan's `avoidTypes` on this route, in route order. */
  hits: RouteCameraHit[];
  /** `hits.length`: cameras of the avoid types on this route. */
  cameraCount: number;
}

/**
 * Why the search for a Privacy route stopped early:
 * - `rate_limited`: the routing service said too many requests (HTTP 429);
 * - `network`: the request failed without an HTTP status (no connection, a timeout);
 * - `error`: anything else, such as a 5xx or the router finding no route around the cameras.
 */
export type DegradedReason = 'rate_limited' | 'network' | 'error';

export interface PlannedRoutes {
  /** Up to 3 routes within the detour cap, fastest first; always includes the recommended one. */
  routes: ScoredRoute[];
  recommendedId: string;
  mode: 'fastest' | 'privacy';
  /** `baselineCameraCount - unavoidableCount`. */
  avoidedCount: number;
  /** Avoid-type cameras still on the recommended route. */
  unavoidableCount: number;
  /** Avoid-type cameras on the fastest route of the first response. */
  baselineCameraCount: number;
  /**
   * True when an avoidance round failed (a provider error after the first request, still failing
   * after one retry) and the best route so far was returned. The search for a Privacy route did
   * not finish, so `unavoidableCount` may overstate what can't be avoided. Absent otherwise.
   */
  degraded?: boolean;
  /** Why the avoidance round failed. Set exactly when `degraded` is. */
  degradedReason?: DegradedReason;
}

export interface PlanOptions {
  privacy: boolean;
  /** Camera types counted on each route and avoided in privacy mode. */
  avoidTypes: CameraType[];
  /**
   * Avoidance re-requests after the first request. Default 6: the provider (Geoapify) returns one
   * route per request, and in camera-dense cities each detour tends to meet one new camera, so the
   * search needs several rounds to converge. Each round costs about 2 Geoapify credits.
   */
  maxRounds?: number;
  /** Detour cap as a ratio of the fastest duration. Default 1.35. */
  detourRatio?: number;
  /** Detour cap as seconds over the fastest duration. Default 900. The larger cap applies. */
  detourSeconds?: number;
  /**
   * Wait before retrying a failed avoidance round, in ms. Default 1000: long enough for a
   * dropped mobile connection to come back, short enough not to hold up the preview.
   */
  retryDelayMs?: number;
  signal?: AbortSignal;
}

/** The relay rejects requests with more than this many `exclude_locations`. */
export const MAX_EXCLUDE_LOCATIONS = 50;

/** The routing provider found no route at all. */
export class NoRouteError extends Error {
  constructor(message = 'No route found') {
    super(message);
    this.name = 'NoRouteError';
  }
}

const ALTERNATES = 2;
const MAX_ROUTES = 3;
const RETRY_DELAY_MS = 1000;
/** The most time spent looking for a way off service roads: the plan is already good to drive. */
const SERVICE_TIMEOUT_MS = 6000;

/**
 * Why a provider call failed, from the error alone: core can't see the app's relay error types,
 * so it reads an HTTP `status` property when there is one. 429 is `rate_limited`, no status is
 * `network` (the request never got an answer), any other status is `error`. A router answer
 * (`NoRouteError`, `ValhallaError`) is `error`: it has no status but the network was fine.
 */
export function degradedReasonOf(err: unknown): DegradedReason {
  if (err instanceof NoRouteError || err instanceof ValhallaError) return 'error';
  const status =
    typeof err === 'object' && err !== null && 'status' in err ? err.status : undefined;
  if (status === 429) return 'rate_limited';
  return typeof status === 'number' ? 'error' : 'network';
}

/** The router answered (no route, or it rejected the request): asking again won't change it. */
function isRouterAnswer(err: unknown): boolean {
  return err instanceof NoRouteError || err instanceof ValhallaError;
}

/** The error an abort of `signal` ends the plan with: its reason, or an `AbortError`. */
function abortErrorOf(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

/** Resolves after `ms`, or rejects as soon as `signal` aborts. */
function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortErrorOf(signal));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortErrorOf(signal!));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function locKey(p: LatLng): string {
  return `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
}

function shapeKey(r: Route): string {
  return `${Math.round(r.durationSeconds)}|${encodePolyline(r.shape, 5)}`;
}

/**
 * Plans routes and, in privacy mode, re-plans around cameras.
 *
 * 1. Requests the route with 2 alternates and scores each by its avoid-type cameras.
 * 2. In privacy mode, while the best route within the cap still has cameras, re-requests with
 *    the cameras on the routes within the cap added to `excludeLocations` as the points on each
 *    route beside them (see `onRoadPoint`; cumulative; capped at
 *    50 with the user's own exclusions first, then the current best route's cameras, then other
 *    routes', then earlier rounds'), up to `maxRounds` times. Stops early when a camera-free route is found or
 *    there is nothing new to exclude.
 * 3. Drops routes over the cap: max(fastest × detourRatio, fastest + detourSeconds), where
 *    "fastest" is the fastest route of the first response.
 * 4. Recommends the fewest cameras, ties broken by duration (privacy), or the fastest route.
 *
 * Alleys, driveways and parking aisles are for leaving the start and reaching a stop or the
 * destination. When the fastest route of the first response stays on them longer than that (see
 * `serviceRoads.ts`), it is asked for again with avoid points on them, at most twice, and replaced
 * if the answer is better and not much longer. The Privacy rounds then keep those points while
 * they help: they come after every camera point, and are given up when they leave no route, when
 * nothing else is left to try and in the last round, so an alley that is the only way past the
 * cameras is still found. A Privacy pick that still ends up on service roads gets at most three
 * requests of its own, and is only replaced by a route with no more cameras. This step never fails or degrades
 * a plan: on any error or timeout the route stays as it was.
 *
 * A trip with stops (`req.stops`) is planned the same way, as one multi-leg route: every request,
 * avoidance rounds included, carries the stops, and cameras are counted and excluded along all of
 * its legs. Routers give no alternates for such routes, so each round returns one route.
 *
 * Only a failure of the first request propagates (or `NoRouteError` if it returns nothing). A
 * failing avoidance round is retried once after `retryDelayMs`, except when the router answered
 * (`NoRouteError`, `ValhallaError`) or the service is rate limiting (HTTP 429: it asks for a
 * minute, so an immediate retry would fail too). If it still fails, the loop ends and the best
 * route so far is returned with `degraded` and `degradedReason` set. An abort always propagates,
 * including one during the wait.
 */
export async function planRoutes(
  provider: RouteProvider,
  req: RouteRequest,
  index: CameraIndex,
  opts: PlanOptions,
): Promise<PlannedRoutes> {
  const maxRounds = Math.max(0, Math.floor(opts.maxRounds ?? 6));
  const detourRatio = opts.detourRatio ?? 1.35;
  const detourSeconds = opts.detourSeconds ?? 900;
  const retryDelayMs = Math.max(0, opts.retryDelayMs ?? RETRY_DELAY_MS);
  const { signal, avoidTypes } = opts;

  const pool: ScoredRoute[] = [];
  const seenShapes = new Set<string>();
  const usedIds = new Set<string>();

  const addRoutes = (routes: Route[], round: number | string): ScoredRoute[] =>
    routes.flatMap((route, i) => {
      const key = shapeKey(route);
      if (seenShapes.has(key)) return [];
      seenShapes.add(key);
      let id = route.id || `route-${round}-${i}`;
      if (usedIds.has(id)) id = `${id}~${round}-${i}`;
      while (usedIds.has(id)) id = `${id}~`;
      usedIds.add(id);
      const hits =
        avoidTypes.length > 0 ? camerasOnRoute(route.shape, index, { types: avoidTypes }) : [];
      const scored = { ...route, id, hits, cameraCount: hits.length };
      pool.push(scored);
      return [scored];
    });

  // Checked here too: a provider may ignore the signal, or settle just as the abort fires.
  const throwIfAborted = (): void => {
    if (signal?.aborted) throw abortErrorOf(signal);
  };

  throwIfAborted();
  const baseReq: RouteRequest = { ...req, alternates: ALTERNATES, roadClasses: true };
  const first = await provider.route(baseReq, signal);
  throwIfAborted();
  if (first.length === 0) throw new NoRouteError();
  addRoutes(first, 0);

  const byDuration = (a: ScoredRoute, b: ScoredRoute): number =>
    a.durationSeconds - b.durationSeconds;
  const byCameras = (a: ScoredRoute, b: ScoredRoute): number =>
    a.cameraCount - b.cameraCount || byDuration(a, b);

  const userExcludes = req.excludeLocations ?? [];
  /** Adds `points` after `excludes`, never in place of one of them. */
  const withPoints = (excludes: LatLng[], points: LatLng[]): LatLng[] => [
    ...excludes,
    ...points.slice(0, Math.max(0, MAX_EXCLUDE_LOCATIONS - excludes.length)),
  ];

  const cameraPoints = (routes: ScoredRoute[]): LatLng[] =>
    routes.flatMap((r) => r.hits.map((h) => onRoadPoint(r, h)));

  /**
   * Looks for a better route than `route` off its service roads, keeping `excludes`: each of
   * `ways` once, and up to `cameraRounds` more requests around new cameras on the answers. Returns
   * the avoid points that led off the service roads, or null when none did. The route found takes
   * the place of `route` in the pool; in privacy mode only if it has no more cameras, and otherwise
   * both stay for the Privacy rounds to improve on.
   */
  const leaveServiceRoads = async (
    route: ScoredRoute,
    excludes: LatLng[],
    ways: ServiceAvoidance[],
    { cameraRounds = 0, maxSeconds = Infinity } = {},
  ): Promise<LatLng[] | null> => {
    const abort = new AbortController();
    const onAbort = (): void => abort.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(onAbort, SERVICE_TIMEOUT_MS);
    try {
      for (const way of ways) {
        const points = serviceAvoidPoints(route, way);
        let kept = excludes;
        for (let round = 0; round <= cameraRounds; round++) {
          const excludeLocations = withPoints(kept, points);
          if (excludeLocations.length === kept.length) break; // nothing to avoid, or no room
          let answer: Route[];
          try {
            answer = await provider.route({ ...baseReq, excludeLocations }, abort.signal);
          } catch (err) {
            throwIfAborted();
            if (isRouterAnswer(err)) break; // no way out with these points
            return null;
          }
          throwIfAborted();
          const found = addRoutes(
            answer.filter(
              (r) =>
                r.durationSeconds <= maxSeconds && isBetterOffService(route, r, req.originHeading),
            ),
            `service-${way}-${round}`,
          );
          const best = found.sort(opts.privacy ? byCameras : byDuration)[0];
          if (abort.signal.aborted && !best) return null;
          if (!best) break;
          if (!opts.privacy || best.cameraCount <= route.cameraCount) {
            pool.splice(pool.indexOf(route), 1);
            return points;
          }
          if (round === cameraRounds) return points;
          kept = mergeExcludes(kept, cameraPoints(found), []);
        }
      }
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  const fastest = [...pool].sort(byDuration)[0]!;
  const wayOff = await leaveServiceRoads(fastest, userExcludes, ['next_street', 'next_block']);
  let servicePoints = wayOff ?? [];

  const baseline = [...pool].sort(byDuration)[0]!;
  const cap = Math.max(
    baseline.durationSeconds * detourRatio,
    baseline.durationSeconds + detourSeconds,
  );
  const withinCap = (): ScoredRoute[] => pool.filter((r) => r.durationSeconds <= cap);
  const bestPrivate = (): ScoredRoute => [...withinCap()].sort(byCameras)[0] ?? baseline;

  let degradedReason: DegradedReason | undefined;
  let excluded: LatLng[] = [];
  if (opts.privacy && avoidTypes.length > 0) {
    const userKeys = new Set(userExcludes.map(locKey));
    let pointsGivenUp = false; // since the last request, so the same cameras are worth asking again
    for (let round = 1; round <= maxRounds; round++) {
      const best = bestPrivate();
      if (best.cameraCount === 0) break;
      // Cameras on every route within the cap, the current best route's first.
      const onRoutes = cameraPoints([
        best,
        ...withinCap()
          .filter((r) => r !== best)
          .sort(byCameras),
      ]);
      const next = mergeExcludes(userExcludes, onRoutes, excluded);
      const prior = new Set([...userExcludes, ...excluded].map(locKey));
      const nothingNew = next.every((p) => prior.has(locKey(p)));
      if (nothingNew && servicePoints.length === 0 && !pointsGivenUp) break;
      if (nothingNew || round === maxRounds) servicePoints = []; // cameras come first
      pointsGivenUp = false;
      // `next` minus the user's own (which may hold duplicates, so don't slice by length).
      excluded = next.filter((p) => !userKeys.has(locKey(p)));
      const roundReq: RouteRequest = {
        ...baseReq,
        excludeLocations: withPoints(next, servicePoints),
      };
      let routes: Route[];
      try {
        routes = await provider.route(roundReq, signal);
      } catch (err) {
        if (signal?.aborted) throw err;
        const reason = degradedReasonOf(err);
        if (isRouterAnswer(err) && servicePoints.length > 0) {
          servicePoints = []; // they may be what left no route: try the cameras alone
          pointsGivenUp = true;
          continue;
        }
        if (isRouterAnswer(err) || reason === 'rate_limited') {
          degradedReason = reason; // keep what we have
          break;
        }
        // Mobile connections drop for a moment; one retry rides that out.
        await wait(retryDelayMs, signal);
        throwIfAborted();
        try {
          routes = await provider.route(roundReq, signal);
        } catch (retryErr) {
          if (signal?.aborted) throw retryErr;
          degradedReason = degradedReasonOf(retryErr); // keep what we have
          break;
        }
      }
      throwIfAborted();
      addRoutes(routes, round);
    }
  }

  // A Privacy pick still on service roads: one more try, around every camera seen so far. Not when
  // it is the fastest route and that had no way off, or after a failed round (busy or offline).
  if (opts.privacy && !degradedReason && (wayOff || bestPrivate() !== fastest)) {
    const known = mergeExcludes(userExcludes, excluded, cameraPoints(withinCap()));
    await leaveServiceRoads(bestPrivate(), known, ['next_street'], {
      cameraRounds: 2,
      maxSeconds: cap,
    });
  }
  const recommended = opts.privacy ? bestPrivate() : baseline;
  const candidates = withinCap().sort(byDuration);
  const chosen = new Set<ScoredRoute>([recommended, baseline]);
  for (const r of candidates) {
    if (chosen.size >= MAX_ROUTES) break;
    chosen.add(r);
  }
  const routes = [...chosen].sort(byDuration);

  return {
    routes,
    recommendedId: recommended.id,
    mode: opts.privacy ? 'privacy' : 'fastest',
    avoidedCount: Math.max(0, baseline.cameraCount - recommended.cameraCount),
    unavoidableCount: recommended.cameraCount,
    baselineCameraCount: baseline.cameraCount,
    ...(degradedReason ? { degraded: true, degradedReason } : {}),
  };
}

/** Concatenates in priority order, deduplicates and caps at `MAX_EXCLUDE_LOCATIONS`. */
function mergeExcludes(user: LatLng[], current: LatLng[], earlier: LatLng[]): LatLng[] {
  const out: LatLng[] = [];
  const seen = new Set<string>();
  for (const p of [...user, ...current, ...earlier]) {
    if (out.length >= MAX_EXCLUDE_LOCATIONS) break;
    const k = locKey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/**
 * The point on `route`'s line beside the camera of `hit`. Routers snap an excluded point to the
 * nearest road, and cameras are often mapped a few meters to the side of the road they watch (on a
 * pole, a sidewalk or a corner), so excluding the camera's own position can block a side road or
 * cross street and leave the road the route actually takes open. The projection lies on that road.
 */
function onRoadPoint(route: Route, hit: RouteCameraHit): LatLng {
  const a = route.shape[hit.shapeIndex];
  const b = route.shape[Math.min(hit.shapeIndex + 1, route.shape.length - 1)];
  if (!a || !b) return { lat: hit.camera.lat, lon: hit.camera.lon };
  return projectToSegment(hit.camera, a, b).point;
}

/** A {@link RouteProvider} that remembers its answers; see {@link memoizeRouteProvider}. */
export interface MemoizedRouteProvider extends RouteProvider {
  /** Forgets every remembered answer (Retry: plan from scratch). */
  clear(): void;
}

export interface MemoizeOptions {
  /** How long an answer is reused. Default 5 minutes. */
  ttlMs?: number;
  /** Most answers kept; the oldest goes first. Default 20. */
  maxEntries?: number;
  /** Clock, for tests. */
  now?: () => number;
}

/** JSON with object keys sorted, so two equal requests built in a different order match. */
function stableKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableKey(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Wraps `provider` so a request identical to one already answered (same origin, stops,
 * destination, exclusions and options, to the last digit) is answered from memory instead of
 * being sent again. The route preview plans the fastest route and the Privacy route for the same
 * trip, and both begin with exactly the same request; with this, the second plan reuses it. The
 * plans come out the same, since the router would have given the same answer.
 *
 * Only successful answers are kept; failures and answers to an aborted request never are. Each
 * call gets its own copies of the routes.
 */
export function memoizeRouteProvider(
  provider: RouteProvider,
  { ttlMs = 5 * 60_000, maxEntries = 20, now = Date.now }: MemoizeOptions = {},
): MemoizedRouteProvider {
  const cache = new Map<string, { at: number; routes: Route[] }>();
  const copy = (routes: Route[]): Route[] => routes.map((r) => ({ ...r }));
  return {
    async route(req: RouteRequest, signal?: AbortSignal): Promise<Route[]> {
      const key = stableKey(req);
      const hit = cache.get(key);
      if (hit && now() - hit.at <= ttlMs) {
        if (signal?.aborted) throw abortErrorOf(signal);
        return copy(hit.routes);
      }
      cache.delete(key);
      const routes = await provider.route(req, signal);
      if (!signal?.aborted) {
        cache.set(key, { at: now(), routes: copy(routes) });
        while (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
      }
      return routes;
    },
    clear: () => cache.clear(),
  };
}
