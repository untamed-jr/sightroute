import type { LiveActivityCommands, LiveActivityState } from '../../modules/live-activity';
import { LIVE_ACTIVITY_TEXT } from './content';
import { decideUpdate, STALE_AFTER_SECONDS } from './throttle';

/** How long "You've arrived" stays on the Lock Screen. */
export const ARRIVED_DISMISS_SECONDS = 120;
/**
 * After iOS refuses to start the activity, how long before asking again. It refuses while the
 * app is in the background (a trip started from CarPlay with the phone locked), so the activity
 * appears once the driver opens the app.
 */
export const START_RETRY_MS = 15_000;
/** How often a held-back update, or the heartbeat, is looked at between fixes. */
export const TICK_MS = 2000;

export interface LiveActivitySession {
  /**
   * Call with the trip's content whenever it may have changed. Starts the activity the first
   * time, then sends only what `decideUpdate` lets through. `enabled` is the driver's setting:
   * turning it off during a trip removes the activity, turning it on starts one.
   */
  sync(state: LiveActivityState, enabled: boolean): void;
  /**
   * Ends the activity for good. With `arrived`, that content stays on the Lock Screen for
   * `ARRIVED_DISMISS_SECONDS`; without, the activity disappears at once. Later calls do nothing.
   */
  finish(arrived?: LiveActivityState): void;
}

export interface LiveActivitySessionDeps {
  now(): number;
}

type Phase = 'idle' | 'starting' | 'live' | 'finished';

/**
 * There is one activity on the phone but there can briefly be two sessions: a trip started in
 * the car begins while the phone's trip screen is still closing, or the other way round. The
 * session that started last owns the activity, and only the owner may end it. Native `start`
 * already replaces whatever was showing, and native `end` ends everything, so without this the
 * older session's goodbye would remove the newer trip's activity.
 */
let owner: object | null = null;
/** Native calls from every session run one after another, in the order they were asked for. */
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(call: () => Promise<T>): Promise<T | undefined> {
  const result = queue.then(call).catch(() => undefined);
  queue = result;
  return result;
}

/**
 * One trip's Live Activity. Everything goes through here, so the native calls stay in order and
 * there is never more than one activity. With no native module (Android, Jest) or a build
 * without the widget extension, every call does nothing.
 */
export function createLiveActivitySession(
  native: LiveActivityCommands | null,
  deps: LiveActivitySessionDeps = { now: Date.now },
): LiveActivitySession {
  let phase: Phase = 'idle';
  /** Changes whenever the activity is started or ended, so a late answer can be told apart. */
  let generation = 0;
  let desired: LiveActivityState | null = null;
  let last: { state: LiveActivityState; sentAtMs: number } | null = null;
  let retryAtMs = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const me = {};

  function stopTimer(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function flush(): void {
    if (phase !== 'live' || owner !== me || !native || !desired || !last) return;
    const nowMs = deps.now();
    if (decideUpdate(last, desired, nowMs) !== 'now') return;
    const state = desired;
    last = { state, sentAtMs: nowMs };
    void enqueue(() => native.update(state, STALE_AFTER_SECONDS));
  }

  function start(state: LiveActivityState): void {
    if (!native) return;
    const nowMs = deps.now();
    if (nowMs < retryAtMs) return;
    if (!native.isEnabled()) {
      retryAtMs = nowMs + START_RETRY_MS;
      return;
    }
    phase = 'starting';
    owner = me;
    const mine = ++generation;
    void enqueue(() => native.start(LIVE_ACTIVITY_TEXT, state, STALE_AFTER_SECONDS)).then(
      (started) => {
        if (mine !== generation) return;
        if (!started) {
          if (owner === me) owner = null;
          phase = 'idle';
          retryAtMs = deps.now() + START_RETRY_MS;
          return;
        }
        phase = 'live';
        last = { state, sentAtMs: deps.now() };
        timer = setInterval(flush, TICK_MS);
        flush();
      },
    );
  }

  function end(state: LiveActivityState | null, dismissAfterSeconds: number): void {
    const mine = owner === me && (phase === 'starting' || phase === 'live');
    generation++;
    stopTimer();
    last = null;
    if (!mine || !native) return;
    owner = null;
    void enqueue(() => native.end(state, dismissAfterSeconds));
  }

  return {
    sync(state, enabled) {
      if (phase === 'finished' || !isLiveActivitySupported(native)) return;
      if (!enabled) {
        end(null, 0);
        phase = 'idle';
        retryAtMs = 0;
        return;
      }
      desired = state;
      if (phase === 'idle') start(state);
      else flush();
    },
    finish(arrived) {
      if (phase === 'finished') return;
      end(arrived ?? null, arrived ? ARRIVED_DISMISS_SECONDS : 0);
      phase = 'finished';
    },
  };
}

/** True in an iOS build that has the Live Activity extension. False on Android and in tests. */
export function isLiveActivitySupported(native: LiveActivityCommands | null): boolean {
  try {
    return native !== null && native.isSupported();
  } catch {
    return false;
  }
}

/**
 * Removes an activity left on the Lock Screen by an earlier run of the app (one that was killed
 * before it could end its trip). Call when the app starts, before any trip.
 */
export function endLeftoverLiveActivity(native: LiveActivityCommands | null): void {
  if (!native || !isLiveActivitySupported(native)) return;
  owner = null;
  void enqueue(() => native.end(null, 0));
}
