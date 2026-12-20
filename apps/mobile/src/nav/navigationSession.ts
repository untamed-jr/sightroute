import {
  CameraIndex,
  createOffRouteDetector,
  NoRouteError,
  haversineMeters,
  legProgress,
  planRoutes as corePlanRoutes,
  snapToRoute,
  type CameraType,
  type Fix,
  type LatLng,
  type PlannedRoutes,
  type RoadAvoid,
  type Route,
  type RouteProgress,
  type RouteProvider,
  type Units,
} from '@sightroute/core';

import { navStrings } from '../i18n/nav';
import { isUsableFix } from './fix';
import { createGuidanceAnnouncer } from './guidance';
import {
  TripTrackingError,
  type TripMode,
  type TripTrackingErrorReason,
  type TripTrackingOptions,
} from './locationTask';
import type { SpeechLine } from './speechQueue';

/** Arrive when this close to the destination (or to a stop). */
export const ARRIVAL_RADIUS_METERS = 30;
/**
 * ...and only on the last stretch of the route, so a route that passes the destination early
 * (a loop, a divided road) doesn't end the trip on the way past.
 */
const ARRIVAL_MAX_REMAINING_METERS = 200;
/** At most one reroute attempt in this time, however long the driver stays off the route. */
export const REROUTE_MIN_INTERVAL_MS = 10_000;
/** Below this speed (m/s) a reported course is noise, so the last good one is kept. */
const MIN_COURSE_SPEED_MPS = 1;
/** A guidance line not started within this time is out of date. */
const GUIDANCE_TTL_MS = 12_000;

export type NavStatus = 'starting' | 'active' | 'arrived' | 'ended' | 'error';
export type NavError = TripTrackingErrorReason | 'no_route';

export interface NavSnapshot {
  mode: 'route' | 'drive';
  status: NavStatus;
  error?: NavError;
  /** The route being followed (route mode). Changes after a reroute. */
  route?: Route;
  /** Progress along `route` at the last usable fix. */
  progress?: RouteProgress;
  /** The last usable fix. */
  fix?: Fix;
  /** Last known course over ground, degrees from north. Held while stopped. */
  heading?: number;
  /** True while the latest fix was too inaccurate to use. */
  weakSignal: boolean;
  rerouting: boolean;
  /** Off route and a reroute could not be made (offline, relay down). */
  rerouteUnavailable: boolean;
  /** The last reroute could not finish planning around cameras; the best route found is used. */
  rerouteDegraded: boolean;
  /** True while the driver is off the route (2 consecutive fixes beyond the threshold). */
  offRoute: boolean;
  /** Stops reached so far on this trip. */
  stopsReached: number;
  /** Stops still ahead, before the destination. */
  stopsAhead: number;
}

/**
 * The trip state that goes with a fix, worked out from that fix. Camera alerts get it together
 * with the fix, so they never act on the state of an earlier one (the snapshot reaches React a
 * render later).
 */
export interface FixContext {
  /** The route being followed at this fix. Undefined in Drive mode. */
  route?: Route;
  /** True when this fix puts the driver off the route (the same test as `NavSnapshot.offRoute`). */
  offRoute: boolean;
}

export interface NavDeps {
  startTracking(onFix: (fix: Fix) => void, options?: TripTrackingOptions): Promise<() => void>;
  planRoutes: typeof corePlanRoutes;
  /** May throw when the relay client can't be built. */
  getRelayClient(): RouteProvider;
  now(): number;
  say(line: SpeechLine): void;
  silence(): void;
}

export interface NavConfig {
  mode: 'route' | 'drive';
  /** Required in route mode. */
  route?: Route;
  /** Where the trip ends; defaults to the end of the route. */
  destination?: LatLng;
  /**
   * Stops before the destination, in order: `route`'s legs end at them. Each is reached on the
   * way (`onArriveAtStop`) without ending the trip; reroutes go through the ones still ahead.
   */
  stops?: readonly LatLng[];
  /** Whether the plan was made with Privacy route on; reroutes keep the same choice. */
  privacy: boolean;
  getIndex(): CameraIndex | null;
  getAvoidTypes(): CameraType[];
  /** Road features to avoid on reroutes (Settings → Route options). None when left out. */
  getRoadAvoids?(): RoadAvoid[];
  getUnits(): Units;
  /** Whether reroutes ask for speed limits (the speed limit sign is on). */
  getSpeedLimits?(): boolean;
  /** True silences voice guidance. */
  isMuted(): boolean;
  /**
   * Called once with every fix, usable or not (camera alerts), along with the trip state for
   * that fix. Called before the snapshot changes and before guidance, a reroute or arrival.
   */
  onFix?(fix: Fix, context: FixContext): void;
  onReroute?(planned: PlannedRoutes): void;
  onArrive?(): void;
  /** The driver reached stop `index` of `stops` (0 for the first). Guidance carries on. */
  onArriveAtStop?(index: number): void;
}

export interface NavigationSession {
  start(): void;
  /** Stops location tracking and speech. Safe to call at any time and more than once. */
  stop(): void;
  getSnapshot(): NavSnapshot;
  subscribe(listener: () => void): () => void;
}

/**
 * One navigation or Drive session: owns location tracking for its lifetime and turns fixes into
 * progress, voice guidance, off-route rerouting and arrival.
 *
 * Tracking can never outlive the session: `stop()` before tracking has finished starting stops
 * it the moment it does, and arrival stops it too.
 */
export function createNavigationSession(config: NavConfig, deps: NavDeps): NavigationSession {
  const tripMode: TripMode = config.mode === 'drive' ? 'drive' : 'navigate';
  let snapshot: NavSnapshot = {
    mode: config.mode,
    status: 'starting',
    route: config.route,
    weakSignal: false,
    rerouting: false,
    rerouteUnavailable: false,
    rerouteDegraded: false,
    offRoute: false,
    stopsReached: 0,
    stopsAhead: config.mode === 'route' ? (config.stops?.length ?? 0) : 0,
  };
  const listeners = new Set<() => void>();
  let started = false;
  let stopped = false;
  let stopTracking: (() => void) | null = null;

  let route = config.route;
  // Always hinted, from the start of the route: without a hint a round trip can snap to its end.
  let hint = 0;
  let offRoute = createOffRouteDetector();
  const announcer = createGuidanceAnnouncer();
  let lastRerouteAt = Number.NEGATIVE_INFINITY;
  let rerouteAbort: AbortController | null = null;
  let currentManeuver = -1;
  /** Stops not reached yet, in order. The route's legs from `legIndex` end at them. */
  let stopsAhead: LatLng[] = config.mode === 'route' ? [...(config.stops ?? [])] : [];
  let stopsReached = 0;
  /** The leg of `route` being driven. A new route starts at its first leg. */
  let legIndex = 0;

  const update = (patch: Partial<NavSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of [...listeners]) listener();
  };

  const endTracking = (): void => {
    const stop = stopTracking;
    stopTracking = null;
    stop?.();
  };

  const useRoute = (next: Route): void => {
    route = next;
    hint = 0;
    offRoute = createOffRouteDetector();
    announcer.reset();
    currentManeuver = -1;
    legIndex = 0;
  };

  const reroute = (from: Fix, destination: LatLng): void => {
    if (rerouteAbort) return;
    const now = deps.now();
    if (now - lastRerouteAt < REROUTE_MIN_INTERVAL_MS) return;
    lastRerouteAt = now;

    // Without camera data the new route can't steer around cameras, but a driver who has left
    // the route still needs one: plan with no cameras and flag it like an unfinished Privacy route.
    const loaded = config.getIndex();
    const index = loaded ?? new CameraIndex([]);
    const abort = new AbortController();
    rerouteAbort = abort;
    update({ rerouting: true });

    // The direction the car is going, so the new route doesn't start with a U-turn. Only a
    // reported course at driving speed: stopped or crawling, the course is noise.
    const moving =
      from.speed !== undefined && Number.isFinite(from.speed) && from.speed >= MIN_COURSE_SPEED_MPS;
    const course =
      moving && from.heading !== undefined && Number.isFinite(from.heading) && from.heading >= 0
        ? { originHeading: from.heading % 360 }
        : {};

    const roadAvoids = config.getRoadAvoids?.() ?? [];
    // Only the stops still ahead: the ones reached are behind the driver.
    const stops = stopsAhead.map((p) => ({ lat: p.lat, lon: p.lon }));
    const plan = (withCourse: boolean) =>
      deps.planRoutes(
        deps.getRelayClient(),
        {
          origin: { lat: from.lat, lon: from.lon },
          ...(withCourse ? course : {}),
          destination: { lat: destination.lat, lon: destination.lon },
          ...(stops.length > 0 ? { stops } : {}),
          units: config.getUnits(),
          ...(config.getSpeedLimits?.() ? { speedLimits: true } : {}),
          ...(roadAvoids.length > 0 ? { avoid: roadAvoids } : {}),
        },
        index,
        { privacy: config.privacy, avoidTypes: config.getAvoidTypes(), signal: abort.signal },
      );

    (async () => {
      let planned: PlannedRoutes;
      try {
        planned = await plan(true);
      } catch (err) {
        // If no road leaves in the reported direction (a bad course, a dead end), a route in
        // any direction is better than none.
        if (
          !(err instanceof NoRouteError) ||
          !('originHeading' in course) ||
          abort.signal.aborted
        ) {
          throw err;
        }
        planned = await plan(false);
      }
      const next = planned.routes.find((r) => r.id === planned.recommendedId) ?? planned.routes[0];
      if (!next || next.shape.length === 0) throw new Error('No route in plan');
      return { planned, next };
    })()
      .then(({ planned, next }) => {
        if (stopped || abort.signal.aborted) return;
        rerouteAbort = null;
        useRoute(next);
        update({
          route: next,
          progress: undefined,
          rerouting: false,
          rerouteUnavailable: false,
          rerouteDegraded: planned.degraded === true || loaded === null,
          offRoute: false,
          stopsAhead: stopsAhead.length,
        });
        config.onReroute?.(planned);
      })
      .catch(() => {
        if (stopped || abort.signal.aborted) return;
        rerouteAbort = null;
        // Relay down or offline: stay on the old route and say so quietly.
        update({ rerouting: false, rerouteUnavailable: true });
      });
  };

  const arrive = (): void => {
    endTracking();
    // A reroute still in flight is moot, and must not bring back the trip arrival clears.
    rerouteAbort?.abort();
    rerouteAbort = null;
    update({ status: 'arrived', rerouting: false, rerouteUnavailable: false });
    if (!config.isMuted()) {
      deps.say({
        priority: 'navigation',
        key: 'arrived',
        text: navStrings.arrivedSpoken,
        expiresAt: deps.now() + GUIDANCE_TTL_MS,
      });
    }
    config.onArrive?.();
  };

  /**
   * Whether this fix reaches the next stop: `'reached'` within `ARRIVAL_RADIUS_METERS` of it (or
   * of the end of the leg that goes to it) on that leg's last stretch; `'passed'` on the route and
   * more than that radius past the leg's end, when no fix came close enough (a GPS gap, a quick
   * stop). Without the second, a missed stop would hold the trip on its leg and it could never
   * arrive.
   */
  const reachesStop = (
    fix: Fix,
    progress: RouteProgress,
    offRoute: boolean,
  ): 'reached' | 'passed' | null => {
    const stop = stopsAhead[0];
    if (!stop || !route) return null;
    // The route's legs line up with the stops ahead only if it has one leg per stop left plus
    // one to the destination; otherwise go by the stop's own position.
    const aligned =
      route.legs !== undefined && route.legs.length - legIndex === stopsAhead.length + 1;
    const leg = aligned ? legProgress(route, progress, legIndex) : null;
    const legEnd = leg ? route.shape[route.legs![legIndex]!.endShapeIndex] : undefined;
    const near =
      haversineMeters(fix, stop) <= ARRIVAL_RADIUS_METERS ||
      (legEnd !== undefined && haversineMeters(fix, legEnd) <= ARRIVAL_RADIUS_METERS);
    if (near && (!leg || leg.metersToLegEnd <= ARRIVAL_MAX_REMAINING_METERS)) return 'reached';
    if (leg && !offRoute && leg.metersToLegEnd < -ARRIVAL_RADIUS_METERS) return 'passed';
    return null;
  };

  const arriveAtStop = (spoken: boolean): void => {
    // A reroute in flight was planned through this stop: it would send the driver back to it.
    if (rerouteAbort) {
      rerouteAbort.abort();
      rerouteAbort = null;
      update({ rerouting: false });
    }
    const index = stopsReached;
    stopsAhead = stopsAhead.slice(1);
    stopsReached += 1;
    legIndex += 1;
    if (spoken && !config.isMuted()) {
      deps.say({
        priority: 'navigation',
        key: 'arrived',
        text: navStrings.stopReachedSpoken,
        expiresAt: deps.now() + GUIDANCE_TTL_MS,
      });
    }
    config.onArriveAtStop?.(index);
  };

  const handleFix = (fix: Fix): void => {
    if (stopped || snapshot.status !== 'active') return;
    if (!isUsableFix(fix)) {
      // No position to judge by: the last known state stands.
      config.onFix?.(fix, { route, offRoute: snapshot.offRoute });
      if (!snapshot.weakSignal) update({ weakSignal: true });
      return;
    }

    let heading = snapshot.heading;
    if (
      fix.heading !== undefined &&
      (fix.speed === undefined || fix.speed >= MIN_COURSE_SPEED_MPS)
    ) {
      heading = fix.heading;
    }

    if (config.mode === 'drive' || !route) {
      config.onFix?.(fix, { route: undefined, offRoute: false });
      update({ fix, heading, weakSignal: false });
      return;
    }

    const progress = snapToRoute(route, fix, hint);
    hint = progress.shapeIndex;
    currentManeuver = progress.maneuverIndex;
    // Decided before alerts see the fix: the fix that takes the driver off the route must
    // already lift the on-route camera filter, or a camera just past a missed turn alerts late.
    const isOff = offRoute(progress, fix.accuracy);
    config.onFix?.(fix, { route, offRoute: isOff });

    const routeEnd = route.shape[route.shape.length - 1];
    const destination = config.destination ?? routeEnd;
    const nearEnd =
      (routeEnd !== undefined && haversineMeters(fix, routeEnd) <= ARRIVAL_RADIUS_METERS) ||
      (destination !== undefined && haversineMeters(fix, destination) <= ARRIVAL_RADIUS_METERS);
    const atStop = reachesStop(fix, progress, isOff);
    if (atStop) {
      arriveAtStop(atStop === 'reached');
      update({
        fix,
        heading,
        progress,
        weakSignal: false,
        stopsReached,
        stopsAhead: stopsAhead.length,
      });
      return;
    }
    // The trip only ends at the destination once every stop is behind the driver.
    if (
      nearEnd &&
      stopsAhead.length === 0 &&
      progress.remainingMeters <= ARRIVAL_MAX_REMAINING_METERS
    ) {
      update({ fix, heading, progress, weakSignal: false });
      arrive();
      return;
    }

    update({
      fix,
      heading,
      progress,
      weakSignal: false,
      offRoute: isOff,
      // Back on the route: the notice has done its job.
      rerouteUnavailable: isOff ? snapshot.rerouteUnavailable : false,
    });
    if (isOff) {
      if (destination) reroute(fix, destination);
      return;
    }

    const line = announcer.next(route, progress, fix.speed, config.getUnits());
    if (line && !config.isMuted()) {
      const forRoute = route;
      deps.say({
        priority: 'navigation',
        key: 'guidance',
        text: line.text,
        expiresAt: deps.now() + GUIDANCE_TTL_MS,
        // The turn was made, or the route changed, before this could be said.
        isStale: () =>
          route !== forRoute || (line.maneuverIndex > 0 && currentManeuver > line.maneuverIndex),
      });
    }
  };

  return {
    start() {
      if (started || stopped) return;
      started = true;
      if (config.mode === 'route' && (!route || route.shape.length === 0)) {
        update({ status: 'error', error: 'no_route' });
        return;
      }
      deps
        .startTracking(handleFix, { mode: tripMode })
        .then((stop) => {
          if (stopped) {
            // Ended while tracking was still starting: stop it right away.
            stop();
            return;
          }
          stopTracking = stop;
          update({ status: 'active' });
        })
        .catch((error: unknown) => {
          if (stopped) return;
          update({
            status: 'error',
            error: error instanceof TripTrackingError ? error.reason : 'unavailable',
          });
        });
    },
    stop() {
      if (stopped) return;
      stopped = true;
      rerouteAbort?.abort();
      rerouteAbort = null;
      endTracking();
      deps.silence();
      if (snapshot.status === 'starting' || snapshot.status === 'active') {
        update({ status: 'ended', rerouting: false });
      }
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
