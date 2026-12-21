import {
  displaySpeed,
  displaySpeedLimit,
  isOverSpeedLimit,
  isValidSpeed,
  speedingThresholdIn,
  speedLimitAt,
  type SpeedingThreshold,
  type Units,
} from '@sightroute/core';

import type { LimitSource, SourcedLimit } from '../speedLimits/speedLimitFeed';
import type { LiveLimit } from './liveSpeedLimit';
import type { NavSnapshot } from './navigationSession';

/** What the speed limit sign and the speed next to it show, in the user's units. */
export interface SpeedReadout {
  /** The posted limit where the driver is; null when unknown (no sign is shown). */
  limit: number | null;
  /** The driver's speed; null when GPS has no valid speed. */
  speed: number | null;
  /** Over the limit by at least the threshold, by the numbers on screen. */
  over: boolean;
  /**
   * Where the limit came from, when there is one: the route, a speed-limit pack on the phone or
   * the live lookup. Internal (tests); the sign looks the same whatever the source.
   */
  source?: LimitSource;
}

export const NO_SPEED_READOUT: SpeedReadout = Object.freeze({
  limit: null,
  speed: null,
  over: false,
});

export interface SpeedReadoutSettings {
  units: Units;
  showSpeedLimit: boolean;
  speedingThreshold: SpeedingThreshold;
}

type ReadoutNav = Pick<
  NavSnapshot,
  'mode' | 'route' | 'progress' | 'fix' | 'offRoute' | 'rerouting' | 'weakSignal'
>;

/** Whether there is no route to read the limit from: Drive mode, off route or rerouting. */
function needsLiveLimit(nav: ReadoutNav): boolean {
  return nav.mode === 'drive' || nav.offRoute || nav.rerouting;
}

/**
 * Whether the limit for the road the driver is on (`useSpeedLimit`: a speed-limit pack on the
 * phone, else the live lookup through the relay) is wanted now: the sign is on, the trip is
 * running, and there is no route to read the limit from.
 */
export function liveSpeedLimitWanted(
  nav: ReadoutNav & Pick<NavSnapshot, 'status'>,
  settings: Pick<SpeedReadoutSettings, 'showSpeedLimit'>,
): boolean {
  return settings.showSpeedLimit && nav.status === 'active' && needsLiveLimit(nav);
}

/**
 * The speed readout for a trip snapshot. On the route, the limit is the route's known limit for
 * the segment the driver is snapped to. In Drive mode, and off route or rerouting, it is `live`:
 * the limit for the road the driver is on, from a speed-limit pack or the live lookup
 * (`useSpeedLimit`). With no data there is no limit, never a guess. The speed is shown only from
 * a valid GPS speed on a usable fix.
 */
export function speedReadout(
  nav: ReadoutNav,
  settings: SpeedReadoutSettings,
  live: SourcedLimit | LiveLimit | null = null,
): SpeedReadout {
  if (!settings.showSpeedLimit) return NO_SPEED_READOUT;
  const rawSpeed = nav.weakSignal ? undefined : nav.fix?.speed;
  const speed = isValidSpeed(rawSpeed) ? displaySpeed(rawSpeed, settings.units) : null;
  let limit: number | null = null;
  let source: LimitSource | undefined;
  if (needsLiveLimit(nav)) {
    if (live) {
      const { value, unit } = live;
      limit = displaySpeedLimit(
        { value, unit, beginShapeIndex: 0, endShapeIndex: 1 },
        settings.units,
      );
      source = 'source' in live ? live.source : 'live';
    }
  } else if (nav.progress) {
    const span = speedLimitAt(nav.route, nav.progress.shapeIndex);
    limit = span ? displaySpeedLimit(span, settings.units) : null;
    if (span) source = 'route';
  }
  const over =
    speed !== null &&
    limit !== null &&
    isOverSpeedLimit(speed, limit, speedingThresholdIn(settings.speedingThreshold, settings.units));
  if (speed === null && limit === null) return NO_SPEED_READOUT;
  return limit === null || source === undefined
    ? { limit, speed, over }
    : { limit, speed, over, source };
}
