import { haversineMeters, type Fix } from '@sightroute/core';

/**
 * Automatic driving alerts: Drive mode (camera alerts and the speed limit sign, no route) starts
 * on its own when the phone moves at driving speed with the map open, and ends once it has been
 * parked for a while. Pure, so it can be tested without a phone; `useAutoDrive.ts` feeds it.
 *
 * Phases:
 * - `watching`: the map home looks for a sustained driving speed, then asks for Drive (`start`).
 * - `trip`: a trip is running (navigation, or Drive started by hand or on its own). Only a Drive
 *   that started on its own (`auto`) ends on its own (`stop`), after a sustained stop.
 * - `paused`: the driver ended a trip by hand. Nothing starts again until the phone has been
 *   stopped for a while, so ending Drive at 40 mph is never undone a few seconds later.
 *
 * The gaps are wide on purpose (hysteresis): 15 mph to start, under 3 mph for 2.5 minutes to
 * stop, so a red light or slow traffic never turns it off and on.
 */
export interface AutoDriveConfig {
  /** At or above this speed a fix counts towards starting (m/s, about 15 mph). */
  startSpeedMps: number;
  /** Consecutive fast fixes needed to start. */
  startFixes: number;
  /** And for at least this long, from the first of them. */
  startHoldMs: number;
  /** Below this speed the phone counts as stopped (m/s, about 3 mph). */
  stopSpeedMps: number;
  /** Stopped this long ends an automatic Drive, and ends a pause. */
  stopHoldMs: number;
  /**
   * The map home only gets a fix after the phone has moved about 25 m, so no fix for this long
   * means it isn't moving.
   */
  staleFixMs: number;
  /** A speed worked out from two positions is only trusted when both are this accurate (m). */
  maxAccuracyMeters: number;
  /** ... and when they are between these many ms apart. */
  derivedSpeedWindowMs: readonly [number, number];
}

export const AUTO_DRIVE: Readonly<AutoDriveConfig> = Object.freeze({
  startSpeedMps: 6.7,
  startFixes: 3,
  startHoldMs: 6_000,
  stopSpeedMps: 1.34,
  stopHoldMs: 150_000,
  staleFixMs: 20_000,
  maxAccuracyMeters: 65,
  derivedSpeedWindowMs: [1_000, 30_000] as const,
});

export type AutoDrivePhase = 'watching' | 'trip' | 'paused';

export interface AutoDriveState {
  phase: AutoDrivePhase;
  /** In `trip`: the trip is a Drive that started on its own, so it may end on its own. */
  auto: boolean;
  /** Fast fixes in a row while watching, and the time of the first. */
  fastFixes: number;
  fastSince: number | null;
  /** Since when the phone has been stopped (trip and paused). */
  slowSince: number | null;
  /** The latest fix seen, for a speed worked out from positions and for staleness. */
  lastFix: Pick<Fix, 'lat' | 'lon' | 'accuracy' | 'timestamp'> | null;
  /** When a fix last had a speed that could be trusted. */
  lastSpeedAt: number | null;
}

export type AutoDriveEvent =
  /** A position. From the map home while watching or paused, from the trip while in one. */
  | { type: 'fix'; fix: Fix }
  /**
   * Time passing with no new position: the map home sends one every few seconds while watching or
   * paused, the trip screen while in a trip.
   */
  | { type: 'tick'; at: number }
  /** A trip started, by hand or because of a `start`. */
  | { type: 'tripStarted' }
  /** The trip ended or the driver left it (after a `stop` too, when it changes nothing). */
  | { type: 'tripEnded' };

/** `start`: open Drive now. `stop`: leave the automatic Drive now. */
export type AutoDriveAction = 'start' | 'stop' | null;

export interface AutoDriveStep {
  state: AutoDriveState;
  action: AutoDriveAction;
}

export function initialAutoDrive(): AutoDriveState {
  return {
    phase: 'watching',
    auto: false,
    fastFixes: 0,
    fastSince: null,
    slowSince: null,
    lastFix: null,
    lastSpeedAt: null,
  };
}

/**
 * The fix's ground speed in m/s: the one the phone reports, else one worked out from the previous
 * position when both are accurate and close enough in time. `undefined` when neither can be
 * trusted (such a fix neither starts nor stops anything).
 */
export function fixSpeed(
  fix: Fix,
  previous: AutoDriveState['lastFix'],
  config: AutoDriveConfig = AUTO_DRIVE,
): number | undefined {
  if (fix.speed !== undefined && Number.isFinite(fix.speed) && fix.speed >= 0) return fix.speed;
  if (!previous) return undefined;
  const dt = fix.timestamp - previous.timestamp;
  const [minDt, maxDt] = config.derivedSpeedWindowMs;
  if (dt < minDt || dt > maxDt) return undefined;
  if (!(
    fix.accuracy <= config.maxAccuracyMeters && previous.accuracy <= config.maxAccuracyMeters
  )) {
    return undefined;
  }
  return haversineMeters(previous, fix) / (dt / 1000);
}

function noAction(state: AutoDriveState): AutoDriveStep {
  return { state, action: null };
}

/** Counts one stopped moment towards `stopHoldMs`; true once it has been reached. */
function stoppedLongEnough(
  state: AutoDriveState,
  since: number,
  at: number,
  config: AutoDriveConfig,
): { slowSince: number; done: boolean } {
  const slowSince = state.slowSince ?? since;
  return { slowSince, done: at - slowSince >= config.stopHoldMs };
}

export function stepAutoDrive(
  state: AutoDriveState,
  event: AutoDriveEvent,
  config: AutoDriveConfig = AUTO_DRIVE,
): AutoDriveStep {
  switch (event.type) {
    case 'tripStarted':
      // An automatic start is already a trip: keep its `auto`.
      if (state.phase === 'trip') return noAction(state);
      return noAction({ ...state, phase: 'trip', auto: false, ...cleared() });

    case 'tripEnded':
      // Ended by hand (or the driver navigated away): wait for a stop before watching again. The
      // positions seen so far are forgotten: an old one would make the stop look long over.
      if (state.phase !== 'trip') return noAction(state);
      return noAction({
        ...state,
        phase: 'paused',
        auto: false,
        ...cleared(),
        lastFix: null,
        lastSpeedAt: null,
      });

    case 'tick': {
      if (state.phase === 'trip') {
        // A trip gets a fix a second while moving. None with a usable speed for a while (no GPS
        // in a parking garage, say) counts as stopped from the last one, so an automatic Drive
        // never stays on for good; a fix at speed starts the count again.
        if (!state.auto || state.lastSpeedAt === null) return noAction(state);
        if (event.at - state.lastSpeedAt < config.staleFixMs) return noAction(state);
        const stopped = stoppedLongEnough(state, state.lastSpeedAt, event.at, config);
        if (!stopped.done) return noAction({ ...state, slowSince: stopped.slowSince });
        return {
          state: { ...state, phase: 'watching', auto: false, ...cleared() },
          action: 'stop',
        };
      }
      // The map home only gets a fix every 25 m: none for a while means the phone isn't moving.
      const last = state.lastFix;
      if (last && event.at - last.timestamp < config.staleFixMs) return noAction(state);
      if (state.phase === 'watching') {
        return noAction(
          state.fastFixes === 0 ? state : { ...state, fastFixes: 0, fastSince: null },
        );
      }
      // Paused: it hasn't moved since the last fix, so count from then.
      const stopped = stoppedLongEnough(state, last?.timestamp ?? event.at, event.at, config);
      if (stopped.done) return noAction({ ...state, phase: 'watching', ...cleared() });
      return noAction({ ...state, slowSince: stopped.slowSince });
    }

    case 'fix': {
      const { fix } = event;
      const at = fix.timestamp;
      const speed = fixSpeed(fix, state.lastFix, config);
      const lastFix = { lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, timestamp: at };
      if (speed === undefined) return noAction({ ...state, lastFix });
      const next: AutoDriveState = { ...state, lastFix, lastSpeedAt: at };

      if (state.phase === 'watching') {
        if (speed < config.startSpeedMps)
          return noAction({ ...next, fastFixes: 0, fastSince: null });
        const fastFixes = state.fastFixes + 1;
        const fastSince = state.fastSince ?? at;
        if (fastFixes >= config.startFixes && at - fastSince >= config.startHoldMs) {
          return { state: { ...next, phase: 'trip', auto: true, ...cleared() }, action: 'start' };
        }
        return noAction({ ...next, fastFixes, fastSince });
      }

      // Started by hand: ended by hand.
      if (state.phase === 'trip' && !state.auto) return noAction(next);

      if (speed >= config.stopSpeedMps) return noAction({ ...next, slowSince: null });
      const stopped = stoppedLongEnough(state, at, at, config);
      if (!stopped.done) return noAction({ ...next, slowSince: stopped.slowSince });
      // Parked: the automatic Drive ends, or the pause does. Watching again either way.
      return {
        state: { ...next, phase: 'watching', auto: false, ...cleared() },
        action: state.phase === 'trip' ? 'stop' : null,
      };
    }
  }
}

function cleared(): Pick<AutoDriveState, 'fastFixes' | 'fastSince' | 'slowSince'> {
  return { fastFixes: 0, fastSince: null, slowSince: null };
}
