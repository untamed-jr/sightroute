import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, type Fix, type Place, type PlannedRoutes } from '@sightroute/core';
import { act, renderHook } from '@testing-library/react-native';

import type { NavDeps } from '../src/nav/navigationSession';
import { useNavigation } from '../src/nav/useNavigation';
import { avoidTypesFor } from '../src/routing/cameraSummary';
import { useSettings } from '../src/state/settings';
import { selectedRoute, useTrip } from '../src/state/trip';
import { eastRoute, eastRouteWithStops, fixAt, planOf, pointAt } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined) }));
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));

// expo-location, mocked the way the screen uses it: through the real `startTripTracking`.
const mockLocation = {
  started: false,
  callback: undefined as ((l: unknown) => void) | undefined,
  watchRemove: jest.fn(),
};
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 },
  ActivityType: { AutomotiveNavigation: 2 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestBackgroundPermissionsAsync: jest.fn(),
  hasStartedLocationUpdatesAsync: jest.fn(async () => mockLocation.started),
  startLocationUpdatesAsync: jest.fn(async () => {
    mockLocation.started = true;
  }),
  stopLocationUpdatesAsync: jest.fn(async () => {
    mockLocation.started = false;
  }),
  watchPositionAsync: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Location = require('expo-location') as Record<string, jest.Mock>;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const TaskManager = require('expo-task-manager') as { defineTask: jest.Mock };
type Executor = (body: { data: unknown; error: unknown }) => Promise<void>;
const taskExecutor = TaskManager.defineTask.mock.calls[0]![1] as Executor;

const destination: Place = {
  id: 'p1',
  name: 'Library',
  label: 'Library, Main Street',
  lat: 0,
  lon: 2000 / 111_195,
};

let clock = 0;
const said: string[] = [];
const index = new CameraIndex([]);

function makeDeps(planRoutes: NavDeps['planRoutes']): Partial<NavDeps> {
  return {
    planRoutes,
    getRelayClient: () => ({ route: async () => [] }),
    now: () => clock,
    say: (line) => {
      const text = typeof line.text === 'function' ? line.text() : line.text;
      if (text) said.push(text);
    },
    silence: jest.fn(),
  };
}

let stamp = 1;
async function deliver(fix: Fix) {
  await act(async () => {
    await taskExecutor({
      data: {
        locations: [
          {
            coords: {
              latitude: fix.lat,
              longitude: fix.lon,
              accuracy: fix.accuracy,
              heading: fix.heading ?? -1,
              speed: fix.speed ?? -1,
            },
            timestamp: stamp++,
          },
        ],
      },
      error: null,
    });
  });
}

const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));

describe('useNavigation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    clock = 0;
    said.length = 0;
    useSettings.getState().resetAll();
    const trip = useTrip.getState();
    trip.setDriving(false);
    trip.clear();
    trip.setDestination(destination);
    trip.setPlanned(planOf(eastRoute()), true);
  });

  it('follows the selected route and marks the trip as navigating', async () => {
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps }),
    );
    await settle();
    expect(result.current.status).toBe('active');
    expect(result.current.route?.id).toBe('east');
    expect(useTrip.getState().navigating).toBe(true);
    expect(Location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();

    await deliver(fixAt(500));
    expect(result.current.progress?.remainingMeters).toBeCloseTo(1500, -1);
    await unmount();
  });

  it('stops location tracking on unmount', async () => {
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { unmount } = await renderHook(() => useNavigation({ mode: 'route', index, deps }));
    await settle();
    expect(Location.startLocationUpdatesAsync).toHaveBeenCalledTimes(1);
    expect(mockLocation.started).toBe(true);

    await unmount();
    await settle();
    expect(Location.stopLocationUpdatesAsync).toHaveBeenCalledTimes(1);
    expect(mockLocation.started).toBe(false);
    expect(useTrip.getState().navigating).toBe(false);
  });

  it('stops tracking when unmounted before tracking has finished starting', async () => {
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { unmount } = await renderHook(() => useNavigation({ mode: 'route', index, deps }));
    // No settle: startLocationUpdatesAsync is still pending.
    await unmount();
    await settle();
    await settle();
    expect(mockLocation.started).toBe(false);
  });

  it('reroutes when off route, at most once per 10 s, and stores the new plan', async () => {
    let fail = true;
    const rerouted = eastRoute('rerouted', 1800, 300 / 111_195);
    const planRoutes = jest.fn(async (): Promise<PlannedRoutes> => {
      if (fail) throw new Error('relay down');
      return planOf(rerouted);
    });
    const deps = makeDeps(planRoutes);
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps }),
    );
    await settle();

    await deliver(fixAt(100, 300));
    expect(planRoutes).not.toHaveBeenCalled();
    await deliver(fixAt(110, 300));
    await settle();
    expect(planRoutes).toHaveBeenCalledTimes(1);
    expect(planRoutes.mock.calls[0]).toEqual([
      expect.anything(),
      expect.objectContaining({
        origin: expect.objectContaining({ lon: expect.closeTo(110 / 111_195, 6) }),
        destination: { lat: destination.lat, lon: destination.lon },
      }),
      index,
      expect.objectContaining({ privacy: true, avoidTypes: ['alpr'] }),
    ]);
    expect(result.current.rerouteUnavailable).toBe(true);
    expect(result.current.route?.id).toBe('east');

    clock = 9000;
    await deliver(fixAt(120, 300));
    await deliver(fixAt(130, 300));
    await settle();
    expect(planRoutes).toHaveBeenCalledTimes(1);

    fail = false;
    clock = 10_000;
    await deliver(fixAt(140, 300));
    await settle();
    expect(planRoutes).toHaveBeenCalledTimes(2);
    expect(result.current.route?.id).toBe('rerouted');
    expect(result.current.rerouteUnavailable).toBe(false);
    expect(selectedRoute(useTrip.getState())?.id).toBe('rerouted');
    expect(useTrip.getState().privacy).toBe(true);
    await unmount();
  });

  it('reroutes with the original plan’s Privacy choice and camera types', async () => {
    // Planned with Privacy route off and "also avoid speed & red-light cameras" on.
    useSettings.getState().set({ avoidEnforcementCameras: true });
    useTrip.getState().setPlanned({ ...planOf(eastRoute()), mode: 'fastest' }, false);
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => planOf(eastRoute('next')));
    const deps = makeDeps(planRoutes);
    const { unmount } = await renderHook(() => useNavigation({ mode: 'route', index, deps }));
    await settle();

    // A setting changed after the plan was made doesn't change how this trip reroutes.
    useSettings.getState().set({ avoidEnforcementCameras: false });
    await deliver(fixAt(100, 300));
    await deliver(fixAt(110, 300));
    await settle();
    expect(planRoutes).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      index,
      expect.objectContaining({ privacy: false, avoidTypes: ['alpr', 'speed', 'red_light'] }),
    );
    expect(useTrip.getState().privacy).toBe(false);
    await unmount();
  });

  it('arrival stops tracking and clears the trip, keeping the destination for the sheet', async () => {
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps }),
    );
    await settle();
    await deliver(fixAt(1900));
    expect(result.current.status).toBe('active');
    await deliver(fixAt(1980));
    await settle();

    expect(result.current.status).toBe('arrived');
    expect(result.current.destination?.name).toBe('Library');
    expect(mockLocation.started).toBe(false);
    expect(useTrip.getState().destination).toBeUndefined();
    expect(useTrip.getState().planned).toBeUndefined();
    expect(said).toContain('You have arrived.');
    await unmount();
  });

  it('moves through the stops: each one reached leaves the trip, and the plan stays', async () => {
    const trip = useTrip.getState();
    const gas: Place = { id: 'gas', name: 'Gas', label: 'Gas, First Street', ...pointAt(700) };
    const cafe: Place = { id: 'cafe', name: 'Cafe', label: 'Cafe, First Street', ...pointAt(1400) };
    trip.addStop(gas);
    trip.addStop(cafe);
    trip.setPlanned(planOf(eastRouteWithStops([700, 1400])), true);
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps }),
    );
    await settle();
    expect(result.current.stops.map((s) => s.id)).toEqual(['gas', 'cafe']);
    expect(result.current.lastStop).toBeUndefined();

    await deliver(fixAt(695));
    await settle();
    expect(result.current.status).toBe('active');
    expect(result.current.lastStop?.id).toBe('gas');
    expect(result.current.stops.map((s) => s.id)).toEqual(['cafe']);
    expect(useTrip.getState().stops.map((s) => s.id)).toEqual(['cafe']);
    expect(useTrip.getState().planned).toBeDefined();
    expect(mockLocation.started).toBe(true);
    expect(said).toContain('You have reached your stop.');

    await deliver(fixAt(1395));
    await deliver(fixAt(1985));
    await settle();
    expect(result.current.status).toBe('arrived');
    expect(result.current.lastStop?.id).toBe('cafe');
    expect(result.current.destination?.name).toBe('Library');
    await unmount();
  });

  it('end() stops tracking and clears the trip', async () => {
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps }),
    );
    await settle();
    await act(async () => result.current.end());
    await settle();
    expect(result.current.status).toBe('ended');
    expect(mockLocation.started).toBe(false);
    expect(useTrip.getState().planned).toBeUndefined();
    await unmount();
  });

  it('forwards every fix to onFix (camera alerts)', async () => {
    const onFix = jest.fn();
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps, onFix }),
    );
    await settle();
    await deliver(fixAt(100));
    // With the trip state of that fix, so alerts can filter by the route in the same call.
    expect(onFix).toHaveBeenCalledWith(expect.objectContaining({ accuracy: 5, heading: 90 }), {
      route: expect.objectContaining({ id: 'east' }),
      offRoute: false,
    });
    await unmount();
  });

  it('Drive mode sets and clears the driving flag and needs no route', async () => {
    useTrip.getState().clear();
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'drive', index: null, deps }),
    );
    await settle();
    expect(result.current.status).toBe('active');
    expect(useTrip.getState().driving).toBe(true);
    await deliver(fixAt(100, 0, { speed: 14 }));
    expect(result.current.fix?.speed).toBe(14);
    await unmount();
    await settle();
    expect(useTrip.getState().driving).toBe(false);
    expect(mockLocation.started).toBe(false);
  });

  it('reports no_route when nothing is selected', async () => {
    useTrip.getState().clear();
    const deps = makeDeps(jest.fn(async () => planOf(eastRoute('x'))));
    const { result, unmount } = await renderHook(() =>
      useNavigation({ mode: 'route', index, deps }),
    );
    await settle();
    expect(result.current).toMatchObject({ status: 'error', error: 'no_route' });
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
    await unmount();
  });
});

describe('avoidTypesFor', () => {
  it('is ALPR only by default, all types with the enforcement setting', () => {
    expect(avoidTypesFor(false)).toEqual(['alpr']);
    expect(avoidTypesFor(true)).toEqual(['alpr', 'speed', 'red_light']);
  });
});
