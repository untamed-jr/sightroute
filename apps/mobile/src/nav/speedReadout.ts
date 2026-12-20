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

import type { NavSnapshot } from './navigationSession';

/** What the speed limit sign and the speed next to it show, in the user's units. */
export interface SpeedReadout {
  /** The posted limit where the driver is; null when unknown (no sign is shown). */
  limit: number | null;
  /** The driver's speed; null when GPS has no valid speed. */
  speed: number | null;
  /** Over the limit by at least the threshold, by the numbers on screen. */
  over: boolean;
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

/**
 * The speed readout for a trip snapshot. The limit is the route's known limit for the segment
 * the driver is snapped to, and only while on the route: off it, or with no data, there is no
 * limit, never a guess. The speed is shown only from a valid GPS speed on a usable fix.
 */
export function speedReadout(
  nav: Pick<NavSnapshot, 'mode' | 'route' | 'progress' | 'fix' | 'offRoute' | 'weakSignal'>,
  settings: SpeedReadoutSettings,
): SpeedReadout {
  if (!settings.showSpeedLimit || nav.mode !== 'route') return NO_SPEED_READOUT;
  const rawSpeed = nav.weakSignal ? undefined : nav.fix?.speed;
  const speed = isValidSpeed(rawSpeed) ? displaySpeed(rawSpeed, settings.units) : null;
  const span =
    nav.progress && !nav.offRoute ? speedLimitAt(nav.route, nav.progress.shapeIndex) : undefined;
  const limit = span ? displaySpeedLimit(span, settings.units) : null;
  const over =
    speed !== null &&
    limit !== null &&
    isOverSpeedLimit(speed, limit, speedingThresholdIn(settings.speedingThreshold, settings.units));
  if (speed === null && limit === null) return NO_SPEED_READOUT;
  return { limit, speed, over };
}
