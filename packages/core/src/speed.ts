import type { Route, SpeedLimitSpan, Units } from './types';

const MPS_TO_MPH = 2.236936;
const MPS_TO_KMH = 3.6;
const KMH_PER_MPH = 1.609344;

/**
 * Whether a reported ground speed can be shown. Platforms report a negative value (iOS -1) or
 * NaN when the speed is unknown.
 */
export function isValidSpeed(speedMps: number | undefined): speedMps is number {
  return speedMps !== undefined && Number.isFinite(speedMps) && speedMps >= 0;
}

/** A ground speed in the user's units (mph or km/h), rounded as it is displayed. */
export function displaySpeed(speedMps: number, units: Units): number {
  return Math.round(speedMps * (units === 'imperial' ? MPS_TO_MPH : MPS_TO_KMH));
}

/**
 * The number to show on the sign, in the user's units. A limit posted in the other unit is
 * converted and rounded; a limit in the user's unit is shown as posted.
 */
export function displaySpeedLimit(span: SpeedLimitSpan, units: Units): number {
  const wanted = units === 'imperial' ? 'mph' : 'kmh';
  if (span.unit === wanted) return Math.round(span.value);
  return Math.round(wanted === 'mph' ? span.value / KMH_PER_MPH : span.value * KMH_PER_MPH);
}

/**
 * The speed limit at a position on the route: the span that holds the segment starting at shape
 * point `shapeIndex` (`RouteProgress.shapeIndex`). Undefined when that stretch has no known limit.
 */
export function speedLimitAt(
  route: Route | undefined,
  shapeIndex: number,
): SpeedLimitSpan | undefined {
  const spans = route?.speedLimits;
  if (!spans || spans.length === 0 || !Number.isFinite(shapeIndex) || shapeIndex < 0) {
    return undefined;
  }
  // Binary search for the last span that begins at or before the segment.
  let lo = 0;
  let hi = spans.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid]!.beginShapeIndex <= shapeIndex) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const span = found >= 0 ? spans[found] : undefined;
  // The segment [shapeIndex, shapeIndex + 1] must lie inside the span.
  return span && shapeIndex < span.endShapeIndex ? span : undefined;
}

/**
 * "Warn when over the limit by" choices, stored as the imperial value (0, 5 or 10 mph). Metric
 * users see the nearest round km/h equivalent.
 */
export const SPEEDING_THRESHOLDS = [0, 5, 10] as const;
export type SpeedingThreshold = (typeof SPEEDING_THRESHOLDS)[number];

const METRIC_THRESHOLDS: Record<SpeedingThreshold, number> = { 0: 0, 5: 8, 10: 16 };

/** A stored threshold in the user's units: 0/5/10 mph or 0/8/16 km/h. */
export function speedingThresholdIn(threshold: SpeedingThreshold, units: Units): number {
  return units === 'imperial' ? threshold : METRIC_THRESHOLDS[threshold];
}

/**
 * Whether the displayed speed is over the displayed limit by at least `threshold` (both already
 * rounded, in the same units), so the warning colour never contradicts the numbers on screen.
 * With threshold 0, any speed above the limit counts.
 */
export function isOverSpeedLimit(speed: number, limit: number, threshold: number): boolean {
  return speed > limit && speed - limit >= threshold;
}

/** How far the speed must fall back under the warning line before another chime can play. */
export const SPEEDING_REARM_MARGIN = 3;

export interface SpeedingWatcher {
  /**
   * Feed the displayed speed and limit (rounded, user's units) with the threshold. Returns true
   * exactly when the driver goes over: once, until the speed falls back below the warning line
   * by `SPEEDING_REARM_MARGIN` or the limit is unknown again.
   */
  update(speed: number | undefined, limit: number | undefined, threshold: number): boolean;
  reset(): void;
}

/** Edge detector for the optional "over the limit" chime, so it plays once per time over. */
export function createSpeedingWatcher(): SpeedingWatcher {
  let over = false;
  return {
    update(speed, limit, threshold) {
      if (speed === undefined || limit === undefined) {
        over = false;
        return false;
      }
      if (over) {
        // Re-arm only once clearly back under the line, so hovering at it doesn't chime again.
        const line = limit + Math.max(threshold, 1);
        if (speed <= line - SPEEDING_REARM_MARGIN) over = false;
        return false;
      }
      if (isOverSpeedLimit(speed, limit, threshold)) {
        over = true;
        return true;
      }
      return false;
    },
    reset() {
      over = false;
    },
  };
}
