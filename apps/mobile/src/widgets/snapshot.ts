import type { WidgetSnapshot } from '../../modules/widgets';
import { widgetStrings } from '../i18n/widgets';
import type { Units } from '@sightroute/core';

/** Every field of a snapshot. Anything else is refused by `isCoordinateFree`. */
export const WIDGET_SNAPSHOT_KEYS = [
  'cameraCount',
  'updatedAtEpochSeconds',
  'homeSet',
  'countCaption',
  'noCountText',
  'routeHomeLabel',
  'driveLabel',
] as const satisfies readonly (keyof WidgetSnapshot)[];

export interface WidgetSnapshotInput {
  /** Cameras within about a mile, or undefined when there is no position to count from. */
  count: number | undefined;
  homeSet: boolean;
  units: Units;
  nowMs: number;
}

/**
 * What the widgets are told. It takes a count, never a position: where the phone is, where Home
 * is and what either is called cannot reach the snapshot from here.
 */
export function buildWidgetSnapshot(input: WidgetSnapshotInput): WidgetSnapshot {
  const count =
    input.count !== undefined && Number.isFinite(input.count)
      ? Math.max(0, Math.round(input.count))
      : null;
  return {
    cameraCount: count,
    updatedAtEpochSeconds: Math.floor(input.nowMs / 1000),
    homeSet: input.homeSet,
    countCaption: widgetStrings.countCaption(count ?? 0, input.units),
    noCountText: widgetStrings.noCount,
    routeHomeLabel: widgetStrings.routeHome,
    driveLabel: widgetStrings.drive,
  };
}

const UNITS: readonly Units[] = ['imperial', 'metric'];
/** The only captions there are, in the language in use: singular and plural, in each unit. */
const captions = (): Set<string> =>
  new Set(
    UNITS.flatMap((units) => [1, 2].map((count) => widgetStrings.countCaption(count, units))),
  );

/**
 * The last check before anything is written where the widget extension can read it: exactly the
 * known fields, a whole non-negative count, a whole-second time, a yes/no, and wording that is
 * the app's own. A latitude or longitude is not a whole non-negative number, and a place name or
 * address is not one of the app's strings, so neither can pass, under any field name.
 */
export function isCoordinateFree(value: unknown): value is WidgetSnapshot {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.length !== WIDGET_SNAPSHOT_KEYS.length) return false;
  if (!WIDGET_SNAPSHOT_KEYS.every((key) => key in v)) return false;
  const wholeAndPositive = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
  return (
    (v.cameraCount === null || wholeAndPositive(v.cameraCount)) &&
    wholeAndPositive(v.updatedAtEpochSeconds) &&
    typeof v.homeSet === 'boolean' &&
    typeof v.countCaption === 'string' &&
    captions().has(v.countCaption) &&
    v.noCountText === widgetStrings.noCount &&
    v.routeHomeLabel === widgetStrings.routeHome &&
    v.driveLabel === widgetStrings.drive
  );
}
