import type { Fix } from '@sightroute/core';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { navStrings } from '../i18n/nav';
import { palette } from '../theme/tokens';
import { toFix, type LocationLike } from './fix';
import { requestLocationAccess } from './locationRequest';
import { requestTripNotificationPermission } from './notificationPermission';

/**
 * Trip location tracking: one stream of fixes while a navigation or Drive session is active,
 * and nothing at all otherwise. See docs/background-location.md for what was checked in the
 * expo-location 58 sources and why this never needs "Always" location.
 *
 * Rules this module keeps:
 * - Only foreground ("While Using the App") permission is ever requested.
 * - Exactly one source of fixes per session: the background-capable task where it can start,
 *   otherwise a foreground watch. Never both, so no fix is delivered twice.
 * - Every started session can be stopped, even if stop is called before start has finished.
 * - A location task left registered by a killed app is stopped when this module loads.
 */

export const TRIP_LOCATION_TASK = 'sightroute-trip-location';

export type TripMode = 'navigate' | 'drive';

export type TripTrackingErrorReason = 'permission' | 'unavailable';

export class TripTrackingError extends Error {
  constructor(readonly reason: TripTrackingErrorReason) {
    super(reason === 'permission' ? 'Location permission not granted' : 'Location unavailable');
    this.name = 'TripTrackingError';
  }
}

export interface TripTrackingOptions {
  /** Picks the Android foreground-service notification text. Default 'navigate'. */
  mode?: TripMode;
}

interface Session {
  onFix: (fix: Fix) => void;
  lastTimestamp: number;
}

/** The session fixes are forwarded to. At most one at a time. */
let session: Session | null = null;
/** Stops whatever the previous `startTripTracking` call started. */
let stopCurrent: (() => Promise<void>) | null = null;

function deliver(target: Session, locations: readonly LocationLike[]): void {
  // Task batches can hold several fixes, and platforms sometimes repeat one: forward them in
  // time order and never the same timestamp twice.
  const ordered = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  for (const location of ordered) {
    if (session !== target) return;
    if (!(location.timestamp > target.lastTimestamp)) continue;
    target.lastTimestamp = location.timestamp;
    target.onFix(toFix(location));
  }
}

async function stopTaskUpdates(): Promise<void> {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TRIP_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(TRIP_LOCATION_TASK);
    }
  } catch {
    // Task manager unavailable (Expo Go, web, tests), or stopping failed: as a last resort drop
    // the registration itself, which also ends the updates.
    try {
      if (await TaskManager.isTaskRegisteredAsync(TRIP_LOCATION_TASK)) {
        await TaskManager.unregisterTaskAsync(TRIP_LOCATION_TASK);
      }
    } catch {
      // Nothing is registered, or there is no task manager on this platform.
    }
  }
}

// Must run at module load: expo-task-manager needs tasks defined at the top level so a fix
// delivered while the app is in the background finds its handler.
TaskManager.defineTask<{ locations?: LocationLike[] }>(
  TRIP_LOCATION_TASK,
  async ({ data, error }) => {
    const target = session;
    if (!target) {
      // No trip is active (the app was restarted, or the trip has ended): never keep location on.
      await stopTaskUpdates();
      return;
    }
    if (error || !data?.locations) return;
    deliver(target, data.locations);
  },
);

/**
 * Task registrations survive an app kill. If the app died mid-trip, the OS would start location
 * again on the next launch with no trip to serve; stop that as soon as the app loads.
 */
const staleCleanup: Promise<void> = stopTaskUpdates();

/** Resolves when any location task left over from a previous run has been stopped. */
export function whenStaleTrackingStopped(): Promise<void> {
  return staleCleanup;
}

async function ensureForegroundPermission(): Promise<void> {
  // Foreground ("When In Use") only. requestBackgroundPermissionsAsync must never be called.
  const permission = await Location.getForegroundPermissionsAsync();
  if (permission.granted) return;
  // Shared with CarPlay's own request: one left unanswered here would hold up every later trip.
  if (permission.canAskAgain && (await requestLocationAccess())) return;
  throw new TripTrackingError('permission');
}

function taskOptions(mode: TripMode): Location.LocationTaskOptions {
  const n = navStrings.notification;
  return {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 1000,
    distanceInterval: 0,
    // Report every fix at once, also while the app is in the background.
    deferredUpdatesInterval: 0,
    deferredUpdatesDistance: 0,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
    pausesUpdatesAutomatically: false,
    // Android: a foreground service with a visible notification keeps updates coming in the
    // background without ACCESS_BACKGROUND_LOCATION.
    foregroundService: {
      notificationTitle: mode === 'drive' ? n.driveTitle : n.navigateTitle,
      notificationBody: mode === 'drive' ? n.driveBody : n.navigateBody,
      notificationColor: palette.accent,
      killServiceOnDestroy: true,
    },
  };
}

/**
 * Starts location updates for a trip and forwards each fix to `onFix`, oldest first.
 *
 * Resolves to a stop function. Call it when the trip ends or the screen unmounts; it is safe to
 * call more than once. Rejects with `TripTrackingError` when permission is denied or no location
 * source can start; nothing is left running in that case.
 */
export function startTripTracking(
  onFix: (f: Fix) => void,
  options: TripTrackingOptions = {},
): Promise<() => void> {
  // Starts run one after another, so two overlapping calls can't both think they own the task.
  const started = startQueue.then(() => startSession(onFix, options));
  startQueue = started.then(
    () => undefined,
    () => undefined,
  );
  return started;
}

let startQueue: Promise<void> = Promise.resolve();

async function startSession(
  onFix: (f: Fix) => void,
  options: TripTrackingOptions,
): Promise<() => void> {
  const mode = options.mode ?? 'navigate';
  await staleCleanup;
  // One trip at a time: a new session replaces the previous one.
  if (stopCurrent) await stopCurrent();

  await ensureForegroundPermission();

  const mine: Session = { onFix, lastTimestamp: 0 };
  session = mine;

  let watch: Location.LocationSubscription | null = null;
  let serviceStarted = false;
  try {
    await Location.startLocationUpdatesAsync(TRIP_LOCATION_TASK, taskOptions(mode));
    serviceStarted = true;
  } catch {
    // Expo Go, a refused foreground-service start, or no task manager: foreground-only updates.
    try {
      watch = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1000,
          distanceInterval: 0,
        },
        (location) => deliver(mine, [location]),
      );
    } catch {
      if (session === mine) session = null;
      throw new TripTrackingError('unavailable');
    }
  }

  // Android 13+: the service's notification is hidden without this permission. Asked only now,
  // after the location prompt has been answered, and never waited on.
  if (serviceStarted) requestTripNotificationPermission();

  let stopping: Promise<void> | null = null;
  const stopAsync = (): Promise<void> => {
    stopping ??= (async () => {
      if (session === mine) session = null;
      if (stopCurrent === stopAsync) stopCurrent = null;
      watch?.remove();
      watch = null;
      // Also on the watch path: makes sure no task registration is left behind.
      const stopped = stopTaskUpdates();
      // A start issued right after this stop waits for it, so a late native stop can never
      // switch off the next trip's updates.
      startQueue = Promise.all([startQueue, stopped]).then(() => undefined);
      await stopped;
    })();
    return stopping;
  };
  stopCurrent = stopAsync;

  return () => {
    void stopAsync();
  };
}

/** True while a trip session is receiving fixes. For tests and diagnostics. */
export function isTripTrackingActive(): boolean {
  return session !== null;
}
