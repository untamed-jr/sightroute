import Constants from 'expo-constants';

import { WidgetsModule, type WidgetsCommands } from '../../modules/widgets';
import { usePlaces } from '../state/places';
import { getLanguage, subscribeLanguage } from '../i18n/language';
import { useSettings } from '../state/settings';
import { buildWidgetSnapshot, isCoordinateFree } from './snapshot';

/** An unchanged count is written again after this long, so its "updated" time stays honest. */
export const REFRESH_AFTER_MS = 15 * 60_000;

export interface WidgetSync {
  /**
   * The number of cameras near the driver, as the map home counts it. `undefined` (no position)
   * changes nothing: the widgets keep the count from the last known position.
   */
  setNearbyCount(count: number | undefined): void;
  /** Follows Home being saved or removed, and the units. Returns a function that stops. */
  start(): () => void;
}

/**
 * Whether this build was made with `SIGHTROUTE_WIDGETS=1` (app.config.ts puts it in `extra`).
 * The native module is linked into every iOS build, so its presence alone doesn't say.
 */
export function widgetsBuilt(): boolean {
  const extra: unknown = Constants.expoConfig?.extra;
  return (
    typeof extra === 'object' && extra !== null && (extra as { widgets?: unknown }).widgets === true
  );
}

function supported(native: WidgetsCommands | null): native is WidgetsCommands {
  try {
    return native !== null && native.isSupported();
  } catch {
    return false;
  }
}

/**
 * Keeps the widgets' snapshot up to date. The only place that writes it. With no native module
 * (Android, Jest) or a build without the App Group, every call does nothing.
 */
export function createWidgetSync(
  native: WidgetsCommands | null,
  deps: { now(): number } = { now: Date.now },
): WidgetSync {
  let count: number | undefined;
  let last: { shown: string; atMs: number } | null = null;

  function flush(): void {
    if (!supported(native)) return;
    const nowMs = deps.now();
    const snapshot = buildWidgetSnapshot({
      count,
      homeSet: usePlaces.getState().home !== undefined,
      units: useSettings.getState().units,
      nowMs,
    });
    const shown = JSON.stringify({ ...snapshot, updatedAtEpochSeconds: 0 });
    if (last && last.shown === shown && nowMs - last.atMs < REFRESH_AFTER_MS) return;
    // Never reached with the builder above; it is here so a later change cannot leak a place.
    if (!isCoordinateFree(snapshot)) return;
    try {
      native.writeSnapshot(snapshot);
      last = { shown, atMs: nowMs };
    } catch {
      // The widgets keep what they had.
    }
  }

  return {
    setNearbyCount(next) {
      if (next === undefined) return;
      count = next;
      flush();
    },
    start() {
      let homeSet = usePlaces.getState().home !== undefined;
      let units = useSettings.getState().units;
      let language = getLanguage();
      const changed = () => {
        const nextHomeSet = usePlaces.getState().home !== undefined;
        const nextUnits = useSettings.getState().units;
        const nextLanguage = getLanguage();
        if (nextHomeSet === homeSet && nextUnits === units && nextLanguage === language) return;
        homeSet = nextHomeSet;
        units = nextUnits;
        language = nextLanguage;
        // Before the first count there is nothing on the widget for these to change.
        if (count !== undefined || last) flush();
      };
      const stopPlaces = usePlaces.subscribe(changed);
      const stopSettings = useSettings.subscribe(changed);
      // The widget's wording is written in the snapshot, so a new language is a new snapshot.
      const stopLanguage = subscribeLanguage(changed);
      return () => {
        stopPlaces();
        stopSettings();
        stopLanguage();
      };
    },
  };
}

let shared: WidgetSync | null = null;

/**
 * Starts the widget snapshot when the JavaScript bundle loads. Does nothing where there are no
 * widgets (Android, or an iOS build made without the widgets flag).
 */
export function registerWidgets(): void {
  if (shared || !WidgetsModule || !widgetsBuilt()) return;
  shared = createWidgetSync(WidgetsModule);
  shared.start();
}

/** Called by the map home with its "cameras near you" count. */
export function reportNearbyCount(count: number | undefined): void {
  shared?.setNearbyCount(count);
}
