import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Fix } from '@sightroute/core';

type Executor = (body: { data: unknown; error: unknown }) => Promise<void>;

interface Mocks {
  location: {
    getForegroundPermissionsAsync: jest.Mock<() => Promise<unknown>>;
    requestForegroundPermissionsAsync: jest.Mock<() => Promise<unknown>>;
    requestBackgroundPermissionsAsync: jest.Mock<() => Promise<unknown>>;
    startLocationUpdatesAsync: jest.Mock<(name: string, options: unknown) => Promise<void>>;
    stopLocationUpdatesAsync: jest.Mock<(name: string) => Promise<void>>;
    hasStartedLocationUpdatesAsync: jest.Mock<(name: string) => Promise<boolean>>;
    watchPositionAsync: jest.Mock<
      (options: unknown, cb: (l: unknown) => void) => Promise<{ remove: () => void }>
    >;
  };
  executor: () => Executor;
  watchRemove: jest.Mock;
  askNotifications: jest.Mock;
  watchCallback: () => (l: unknown) => void;
}

const granted = { granted: true, canAskAgain: true };
const denied = { granted: false, canAskAgain: true };

/** Loads a fresh copy of the module with fresh mocks, like an app start. */
function load(setup: (m: Mocks['location']) => void = () => undefined) {
  jest.resetModules();
  let executor: Executor | undefined;
  let watchCallback: ((l: unknown) => void) | undefined;
  const watchRemove = jest.fn();
  let started = false;
  const location: Mocks['location'] = {
    getForegroundPermissionsAsync: jest.fn(async () => granted),
    requestForegroundPermissionsAsync: jest.fn(async () => granted),
    requestBackgroundPermissionsAsync: jest.fn(async () => granted),
    startLocationUpdatesAsync: jest.fn(async () => {
      started = true;
    }),
    stopLocationUpdatesAsync: jest.fn(async () => {
      started = false;
    }),
    hasStartedLocationUpdatesAsync: jest.fn(async () => started),
    watchPositionAsync: jest.fn(async (_options, cb) => {
      watchCallback = cb;
      return { remove: watchRemove };
    }),
  };
  setup(location);
  const askNotifications = jest.fn();
  jest.doMock('../src/nav/notificationPermission', () => ({
    requestTripNotificationPermission: askNotifications,
  }));
  jest.doMock('expo-location', () => ({
    ...location,
    Accuracy: { BestForNavigation: 6 },
    ActivityType: { AutomotiveNavigation: 2 },
  }));
  jest.doMock('expo-task-manager', () => ({
    defineTask: (_name: string, fn: Executor) => {
      executor = fn;
    },
    isTaskRegisteredAsync: jest.fn(async () => false),
    unregisterTaskAsync: jest.fn(async () => undefined),
  }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('../src/nav/locationTask') as typeof import('../src/nav/locationTask');
  return {
    mod,
    location,
    watchRemove,
    askNotifications,
    executor: () => executor!,
    watchCallback: () => watchCallback!,
  };
}

const at = (timestamp: number, latitude = 37) => ({
  coords: { latitude, longitude: -122, accuracy: 5, heading: -1, speed: 10 },
  timestamp,
});

describe('trip location tracking', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('defines the task when the module loads', () => {
    const { executor, mod } = load();
    expect(typeof executor()).toBe('function');
    expect(mod.TRIP_LOCATION_TASK).toBe('sightroute-trip-location');
  });

  it('stops a location task left running by a previous app run', async () => {
    const { mod, location } = load((l) => {
      l.hasStartedLocationUpdatesAsync.mockResolvedValueOnce(true);
    });
    await mod.whenStaleTrackingStopped();
    expect(location.stopLocationUpdatesAsync).toHaveBeenCalledWith(mod.TRIP_LOCATION_TASK);
  });

  it('stops updates if the task fires with no trip active', async () => {
    const { mod, location, executor } = load();
    await mod.whenStaleTrackingStopped();
    location.hasStartedLocationUpdatesAsync.mockResolvedValueOnce(true);
    await executor()({ data: { locations: [at(1)] }, error: null });
    expect(location.stopLocationUpdatesAsync).toHaveBeenCalledTimes(1);
  });

  it('starts background-capable updates with foreground permission only', async () => {
    const { mod, location } = load();
    const stop = await mod.startTripTracking(() => undefined);
    expect(location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
    expect(location.watchPositionAsync).not.toHaveBeenCalled();
    expect(location.startLocationUpdatesAsync).toHaveBeenCalledWith(
      mod.TRIP_LOCATION_TASK,
      expect.objectContaining({
        accuracy: 6,
        activityType: 2,
        showsBackgroundLocationIndicator: true,
        pausesUpdatesAutomatically: false,
        foregroundService: expect.objectContaining({
          notificationTitle: 'Sightroute is guiding your trip',
          notificationBody: 'Camera alerts are on',
          killServiceOnDestroy: true,
        }),
      }),
    );
    stop();
  });

  it('uses the Drive mode notification in Drive mode', async () => {
    const { mod, location } = load();
    const stop = await mod.startTripTracking(() => undefined, { mode: 'drive' });
    expect(location.startLocationUpdatesAsync).toHaveBeenCalledWith(
      mod.TRIP_LOCATION_TASK,
      expect.objectContaining({
        foregroundService: expect.objectContaining({ notificationTitle: 'Camera alerts are on' }),
      }),
    );
    stop();
  });

  it('starts when CarPlay’s request is the one iOS answers, so later trips are not held up', async () => {
    const { mod, location } = load((l) => {
      l.getForegroundPermissionsAsync.mockResolvedValue(denied);
      // iOS drops the answer to the earlier of two overlapping requests.
      l.requestForegroundPermissionsAsync.mockReturnValueOnce(new Promise(() => undefined));
    });
    const trip = mod.startTripTracking(() => undefined);
    while (location.requestForegroundPermissionsAsync.mock.calls.length === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const shared = require('../src/nav/locationRequest') as {
      requestLocationAccess(): Promise<boolean>;
    };
    expect(await shared.requestLocationAccess()).toBe(true);
    const stop = await trip;
    expect(location.startLocationUpdatesAsync).toHaveBeenCalledTimes(1);
    stop();
  });

  it('asks for foreground permission when needed and rejects when denied', async () => {
    const { mod, location } = load((l) => {
      l.getForegroundPermissionsAsync.mockResolvedValue(denied);
      l.requestForegroundPermissionsAsync.mockResolvedValue(denied);
    });
    await expect(mod.startTripTracking(() => undefined)).rejects.toMatchObject({
      reason: 'permission',
    });
    expect(location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
    expect(location.startLocationUpdatesAsync).not.toHaveBeenCalled();
    expect(mod.isTripTrackingActive()).toBe(false);
  });

  it('asks to show the trip notification once location is granted and the service started', async () => {
    const { mod, location, askNotifications } = load((l) => {
      l.getForegroundPermissionsAsync.mockResolvedValue(denied);
    });
    location.startLocationUpdatesAsync.mockImplementation(async () => {
      // Never in parallel with the location prompt: Android drops one of the two.
      expect(location.requestForegroundPermissionsAsync).toHaveBeenCalled();
      expect(askNotifications).not.toHaveBeenCalled();
    });
    const stop = await mod.startTripTracking(() => undefined, { mode: 'drive' });
    expect(askNotifications).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not ask about notifications when there is no service notification', async () => {
    const watching = load((l) => {
      l.startLocationUpdatesAsync.mockRejectedValue(new Error('Foreground service not allowed'));
    });
    const stop = await watching.mod.startTripTracking(() => undefined);
    expect(watching.askNotifications).not.toHaveBeenCalled();
    stop();

    const refused = load((l) => {
      l.getForegroundPermissionsAsync.mockResolvedValue(denied);
      l.requestForegroundPermissionsAsync.mockResolvedValue(denied);
    });
    await expect(refused.mod.startTripTracking(() => undefined)).rejects.toBeDefined();
    expect(refused.askNotifications).not.toHaveBeenCalled();
  });

  it('forwards task fixes oldest first and never the same one twice', async () => {
    const { mod, executor } = load();
    const fixes: Fix[] = [];
    const stop = await mod.startTripTracking((f) => fixes.push(f));
    await executor()({ data: { locations: [at(3000), at(1000), at(2000)] }, error: null });
    await executor()({ data: { locations: [at(3000), at(2500), at(4000)] }, error: null });
    expect(fixes.map((f) => f.timestamp)).toEqual([1000, 2000, 3000, 4000]);
    expect(fixes[0]).toMatchObject({ lat: 37, lon: -122, accuracy: 5, speed: 10 });
    expect(fixes[0]!.heading).toBeUndefined();
    stop();
  });

  it('ignores task errors and empty bodies', async () => {
    const { mod, executor } = load();
    const onFix = jest.fn();
    const stop = await mod.startTripTracking(onFix);
    await executor()({ data: null, error: { code: 1, message: 'x' } });
    await executor()({ data: {}, error: null });
    expect(onFix).not.toHaveBeenCalled();
    stop();
  });

  it('stop ends the updates, is safe to repeat, and no later fix is delivered', async () => {
    const { mod, location, executor } = load();
    const onFix = jest.fn();
    const stop = await mod.startTripTracking(onFix);
    stop();
    stop();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(location.stopLocationUpdatesAsync).toHaveBeenCalledTimes(1);
    expect(mod.isTripTrackingActive()).toBe(false);
    await executor()({ data: { locations: [at(9000)] }, error: null });
    expect(onFix).not.toHaveBeenCalled();
  });

  it('falls back to a foreground watch when the task cannot start, never both', async () => {
    const { mod, location, watchCallback, watchRemove } = load((l) => {
      l.startLocationUpdatesAsync.mockRejectedValue(new Error('Foreground service not allowed'));
    });
    const fixes: Fix[] = [];
    const stop = await mod.startTripTracking((f) => fixes.push(f));
    expect(location.watchPositionAsync).toHaveBeenCalledTimes(1);
    watchCallback()(at(1000));
    watchCallback()(at(1000));
    watchCallback()(at(2000));
    expect(fixes.map((f) => f.timestamp)).toEqual([1000, 2000]);
    stop();
    await new Promise((r) => setTimeout(r, 0));
    expect(watchRemove).toHaveBeenCalledTimes(1);
    watchCallback()(at(3000));
    expect(fixes).toHaveLength(2);
  });

  it('rejects as unavailable when no location source can start, leaving nothing running', async () => {
    const { mod } = load((l) => {
      l.startLocationUpdatesAsync.mockRejectedValue(new Error('no task manager'));
      l.watchPositionAsync.mockRejectedValue(new Error('location services off'));
    });
    await expect(mod.startTripTracking(() => undefined)).rejects.toMatchObject({
      reason: 'unavailable',
    });
    expect(mod.isTripTrackingActive()).toBe(false);
  });

  it('a start right after a stop waits for it, so the late stop cannot switch the new trip off', async () => {
    const { mod, location } = load();
    const stop = await mod.startTripTracking(() => undefined);

    // The first stop's native check is slow.
    let release: ((started: boolean) => void) | undefined;
    location.hasStartedLocationUpdatesAsync.mockImplementationOnce(
      () =>
        new Promise<boolean>((r) => {
          release = r;
        }),
    );
    stop();
    const second = jest.fn();
    const restarted = mod.startTripTracking(second);
    await new Promise((r) => setTimeout(r, 0));
    // The new start has not touched the native side yet.
    expect(location.startLocationUpdatesAsync).toHaveBeenCalledTimes(1);

    release?.(true);
    const stopSecond = await restarted;
    await new Promise((r) => setTimeout(r, 0));
    expect(location.startLocationUpdatesAsync).toHaveBeenCalledTimes(2);
    expect(await location.hasStartedLocationUpdatesAsync('x')).toBe(true);
    expect(mod.isTripTrackingActive()).toBe(true);
    stopSecond();
  });

  it('a new trip replaces the previous one', async () => {
    const { mod, executor } = load();
    const first = jest.fn();
    const second = jest.fn();
    await mod.startTripTracking(first);
    const stop = await mod.startTripTracking(second);
    await executor()({ data: { locations: [at(1000)] }, error: null });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    stop();
  });
});
