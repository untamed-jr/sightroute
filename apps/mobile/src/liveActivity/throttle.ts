import type { LiveActivityState } from '../../modules/live-activity';

/**
 * At most one update in this long when only a number moved (a distance or the arrival time).
 * iOS gives an app a budget for Live Activity updates and slows an app that spends it too fast.
 */
export const QUIET_UPDATE_INTERVAL_MS = 4000;
/**
 * With nothing to say, the content is sent again this often, which pushes the stale date on. A
 * car waiting at a light changes nothing on the activity, but the trip is still alive.
 */
export const HEARTBEAT_INTERVAL_MS = 60_000;
/**
 * How long after an update iOS marks the activity out of date. Only reached when updates stop:
 * the app was closed, or iOS suspended it. Three heartbeats, so one late one does not show.
 */
export const STALE_AFTER_SECONDS = 180;

export type UpdateDecision = 'now' | 'later' | 'none';

const NUMBER_KEYS = [
  'distance',
  'arrivalEpochSeconds',
  'remaining',
  'cameraText',
  'cameraDistance',
] as const satisfies readonly (keyof LiveActivityState)[];

/** True when what the driver has to do, or be warned about, changed. */
function meaningChanged(a: LiveActivityState, b: LiveActivityState): boolean {
  return (
    a.symbol !== b.symbol ||
    a.instruction !== b.instruction ||
    // A warning started, ended, or moved on to another kind of camera.
    a.cameraSymbol !== b.cameraSymbol
  );
}

function numbersChanged(a: LiveActivityState, b: LiveActivityState): boolean {
  return NUMBER_KEYS.some((key) => a[key] !== b[key]);
}

/**
 * Whether to send `next` to the Live Activity, given what was sent last and when.
 *
 * - `now`: the maneuver changed, or a camera warning started or ended.
 * - `now`, but no more often than `QUIET_UPDATE_INTERVAL_MS`: a rounded distance or the arrival
 *   minute changed. Until then the answer is `later`; the next fix asks again.
 * - `now` every `HEARTBEAT_INTERVAL_MS` when nothing changed, to keep the stale date ahead.
 * - `none` otherwise.
 */
export function decideUpdate(
  last: { state: LiveActivityState; sentAtMs: number },
  next: LiveActivityState,
  nowMs: number,
): UpdateDecision {
  if (meaningChanged(last.state, next)) return 'now';
  const sinceLast = nowMs - last.sentAtMs;
  if (numbersChanged(last.state, next)) {
    return sinceLast >= QUIET_UPDATE_INTERVAL_MS ? 'now' : 'later';
  }
  return sinceLast >= HEARTBEAT_INTERVAL_MS ? 'now' : 'none';
}
