import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  CameraIndex,
  NoRouteError,
  ValhallaError,
  type Camera,
  type LatLng,
  type Place,
  type Route,
  type RouteProvider,
  type RouteRequest,
} from '@sightroute/core';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { RelayUnavailableError } from '../src/api/relay';
import {
  classifyPlanError,
  usePlannedRoutes,
  type PlannerDeps,
} from '../src/routing/usePlannedRoutes';
import { useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-location', () => ({
  PermissionStatus: { GRANTED: 'granted' },
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

const ORIGIN: LatLng = { lat: 0, lon: 0 };
const DEST: Place = { id: 'dest', name: 'Library', label: 'Library, Town', lat: 0, lon: 0.02 };

function line(points: Array<[number, number]>): LatLng[] {
  return points.map(([lat, lon]) => ({ lat, lon }));
}

/** Fastest: straight along the equator, past an ALPR. */
const FAST: Route = {
  id: 'fast',
  shape: line([
    [0, 0],
    [0, 0.01],
    [0, 0.02],
  ]),
  distanceMeters: 2200,
  durationSeconds: 600,
  maneuvers: [],
  summary: 'Main St',
};

/** A little slower, bowing north, past no cameras. */
const SCENIC: Route = {
  id: 'scenic',
  shape: line([
    [0, 0],
    [0.005, 0.01],
    [0, 0.02],
  ]),
  distanceMeters: 2500,
  durationSeconds: 720,
  maneuvers: [],
  summary: 'Park Ave',
};

const CAMERAS: Camera[] = [
  { id: 'alpr-1', lat: 0, lon: 0.01, type: 'alpr' },
  { id: 'speed-1', lat: 0, lon: 0.015, type: 'speed' },
];

function fakeProvider(impl?: (req: RouteRequest) => Promise<Route[]>) {
  const route = jest.fn<(req: RouteRequest, signal?: AbortSignal) => Promise<Route[]>>(
    impl ?? (async () => [FAST, SCENIC]),
  );
  const provider: RouteProvider = { route };
  return { provider, route };
}

function deps(provider: RouteProvider, origin: LatLng | null = ORIGIN): PlannerDeps {
  return { provider, index: new CameraIndex(CAMERAS), getOrigin: async () => origin };
}

describe('usePlannedRoutes', () => {
  beforeEach(() => {
    useSettings.getState().resetAll();
  });

  it('plans the fastest route with Privacy route off, in one request', async () => {
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, false, d));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeUndefined();
    expect(result.current.data?.recommendedId).toBe('fast');
    expect(result.current.data?.mode).toBe('fastest');
    expect(route).toHaveBeenCalledTimes(1);
    const req = route.mock.calls[0]![0];
    expect(req.origin).toEqual(ORIGIN);
    expect(req.destination).toEqual({ lat: DEST.lat, lon: DEST.lon });
    expect(req.units).toBe('imperial');
  });

  it('plans the whole trip through its stops, and re-plans when the stops change', async () => {
    const { provider, route } = fakeProvider(async () => [FAST]);
    const d = deps(provider);
    const gas: Place = { id: 'gas', name: 'Gas', label: 'Gas, Town', lat: 0.001, lon: 0.005 };
    const cafe: Place = { id: 'cafe', name: 'Cafe', label: 'Cafe, Town', lat: 0.002, lon: 0.01 };
    const { result, rerender } = await renderHook(
      ({ stops }: { stops: Place[] }) => usePlannedRoutes(DEST, true, d, stops),
      { initialProps: { stops: [gas] } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    for (const [req] of route.mock.calls) {
      expect(req.stops).toEqual([{ lat: gas.lat, lon: gas.lon }]);
    }

    const calls = route.mock.calls.length;
    // A new array with the same stops is the same trip: no new plan.
    await rerender({ stops: [{ ...gas }] });
    expect(route.mock.calls.length).toBe(calls);

    await rerender({ stops: [cafe, gas] });
    await waitFor(() => expect(route.mock.calls.length).toBeGreaterThan(calls));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(route.mock.calls.at(-1)![0].stops).toEqual([
      { lat: cafe.lat, lon: cafe.lon },
      { lat: gas.lat, lon: gas.lon },
    ]);
  });

  it('plans nothing while disabled, and keeps what it had', async () => {
    const { provider, route } = fakeProvider(async () => [FAST]);
    const d = deps(provider);
    const gas: Place = { id: 'gas', name: 'Gas', label: 'Gas, Town', lat: 0.001, lon: 0.005 };
    const { result, rerender } = await renderHook(
      ({ stops, enabled }: { stops: Place[]; enabled: boolean }) =>
        usePlannedRoutes(DEST, false, d, stops, enabled),
      { initialProps: { stops: [gas], enabled: true } },
    );
    await waitFor(() => expect(result.current.data?.recommendedId).toBe('fast'));
    expect(route).toHaveBeenCalledTimes(1);

    // A trip being driven drops each stop it reaches; the hidden preview must not plan again.
    await rerender({ stops: [gas], enabled: false });
    await rerender({ stops: [], enabled: false });
    await act(async () => undefined);
    expect(route).toHaveBeenCalledTimes(1);

    await rerender({ stops: [], enabled: true });
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2));
  });

  it('never returns a plan made for other stops', async () => {
    const { provider } = fakeProvider(async () => [FAST]);
    const d = deps(provider);
    const gas: Place = { id: 'gas', name: 'Gas', label: 'Gas, Town', lat: 0.001, lon: 0.005 };
    const seen: Array<{ data?: unknown; key?: string; stops: string }> = [];
    const { result, rerender } = await renderHook(
      ({ stops }: { stops: Place[] }) => {
        const state = usePlannedRoutes(DEST, false, d, stops);
        seen.push({ data: state.data, key: state.stopsKey, stops: stops.map((s) => s.id).join() });
        return state;
      },
      { initialProps: { stops: [] as Place[] } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.stopsKey).toBe('');
    seen.length = 0;
    await rerender({ stops: [gas] });
    // Not even for the one render before the new plan starts.
    const withGas = seen.filter((s) => s.stops === 'gas');
    expect(withGas.length).toBeGreaterThan(0);
    for (const s of withGas) {
      if (s.data !== undefined) expect(s.key).toBe('gas@0.001,0.005');
    }
    expect(withGas[0]!.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.stopsKey).toBe('gas@0.001,0.005');
  });

  it('sends no stops on a trip without them', async () => {
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, false, d));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(route.mock.calls[0]![0]).not.toHaveProperty('stops');
  });

  it('re-plans when the Privacy route toggle changes and reuses plans when toggling back', async () => {
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result, rerender } = await renderHook(
      ({ privacy }: { privacy: boolean }) => usePlannedRoutes(DEST, privacy, d),
      { initialProps: { privacy: false } },
    );
    await waitFor(() => expect(result.current.data?.recommendedId).toBe('fast'));
    expect(route).toHaveBeenCalledTimes(1);

    // The Privacy plan starts with the very request the fastest plan made: it is not sent again,
    // and here the answer already holds a camera-free route, so no round is needed.
    await rerender({ privacy: true });
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));
    expect(route).toHaveBeenCalledTimes(1);
    expect(result.current.data?.recommendedId).toBe('scenic');
    expect(result.current.data?.baselineCameraCount).toBe(1);
    expect(result.current.data?.avoidedCount).toBe(1);
    expect(result.current.data?.unavoidableCount).toBe(0);

    await rerender({ privacy: false });
    await waitFor(() => expect(result.current.data?.mode).toBe('fastest'));
    expect(route).toHaveBeenCalledTimes(1);
  });

  it('sends only the avoidance rounds when the Privacy plan follows the fastest one', async () => {
    const { provider, route } = fakeProvider(async (req) =>
      (req.excludeLocations ?? []).length > 0 ? [SCENIC] : [FAST],
    );
    const d = deps(provider);
    const { result, rerender } = await renderHook(
      ({ privacy }: { privacy: boolean }) => usePlannedRoutes(DEST, privacy, d),
      { initialProps: { privacy: false } },
    );
    await waitFor(() => expect(result.current.data?.mode).toBe('fastest'));
    await rerender({ privacy: true });
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));
    expect(result.current.data?.recommendedId).toBe('scenic');
    // 1 (fastest) + 1 (one avoidance round); without reuse it would be 3.
    expect(route).toHaveBeenCalledTimes(2);
    expect(route.mock.calls[1]![0].excludeLocations?.length).toBeGreaterThan(0);
  });

  it('keeps the start of the first plan when the next fix is only GPS jitter away', async () => {
    const { provider, route } = fakeProvider(async (req) =>
      (req.excludeLocations ?? []).length > 0 ? [SCENIC] : [FAST],
    );
    // About 5 m north of ORIGIN: the puck moving while the phone sits still.
    const fixes = [ORIGIN, { lat: 0.000045, lon: 0 }];
    let i = 0;
    const d: PlannerDeps = {
      provider,
      index: new CameraIndex(CAMERAS),
      getOrigin: async () => fixes[Math.min(i++, fixes.length - 1)]!,
    };
    const { result, rerender } = await renderHook(
      ({ privacy }: { privacy: boolean }) => usePlannedRoutes(DEST, privacy, d),
      { initialProps: { privacy: false } },
    );
    await waitFor(() => expect(result.current.data?.mode).toBe('fastest'));
    await rerender({ privacy: true });
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));
    expect(route).toHaveBeenCalledTimes(2);
    expect(route.mock.calls.map((c) => c[0].origin)).toEqual([ORIGIN, ORIGIN]);
  });

  it('plans from the new position once the phone has really moved', async () => {
    const { provider, route } = fakeProvider();
    const far = { lat: 0.001, lon: 0 }; // about 110 m
    const fixes = [ORIGIN, far];
    let i = 0;
    const d: PlannerDeps = {
      provider,
      index: new CameraIndex(CAMERAS),
      getOrigin: async () => fixes[Math.min(i++, fixes.length - 1)]!,
    };
    const { result, rerender } = await renderHook(
      ({ privacy }: { privacy: boolean }) => usePlannedRoutes(DEST, privacy, d),
      { initialProps: { privacy: false } },
    );
    await waitFor(() => expect(result.current.data?.mode).toBe('fastest'));
    await rerender({ privacy: true });
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));
    expect(route.mock.calls[1]![0].origin).toEqual(far);
  });

  it('asks the relay again on retry, even for a request it answered before', async () => {
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, false, d));
    await waitFor(() => expect(result.current.data?.mode).toBe('fastest'));
    await act(async () => result.current.retry());
    await waitFor(() => expect(route).toHaveBeenCalledTimes(2));
  });

  it('avoids speed and red-light cameras too when the setting is on', async () => {
    useSettings.getState().set({ avoidEnforcementCameras: true });
    const { provider } = fakeProvider(async () => [FAST]);
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.loading).toBe(false));
    // Both the ALPR and the speed camera count against the only route.
    expect(result.current.data?.unavoidableCount).toBe(2);
  });

  it('sends the Route options on every request and re-plans when they change', async () => {
    useSettings.getState().set({ avoidTolls: true, avoidFerries: true });
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));
    // Core's planner keeps `avoid` on every avoidance round (packages/core planner tests).
    expect(route).toHaveBeenCalledTimes(1);
    expect(route.mock.calls[0]![0].avoid).toEqual(['tolls', 'ferries']);

    route.mockClear();
    await act(async () => useSettings.getState().set({ avoidHighways: true }));
    await waitFor(() => expect(route).toHaveBeenCalled());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(route.mock.calls[0]![0].avoid).toEqual(['tolls', 'highways', 'ferries']);
  });

  it('re-plans with speed limits when the speed limit sign is turned on', async () => {
    useSettings.getState().set({ showSpeedLimit: false });
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));
    expect(route.mock.calls[0]![0].speedLimits).toBeFalsy();

    route.mockClear();
    await act(async () => useSettings.getState().set({ showSpeedLimit: true }));
    await waitFor(() => expect(route).toHaveBeenCalled());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(route.mock.calls[0]![0].speedLimits).toBe(true);
  });

  it('re-plans when the app language changes, so turn instructions follow it', async () => {
    useSettings.getState().set({ language: 'en' });
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.data?.mode).toBe('privacy'));

    route.mockClear();
    await act(async () => useSettings.getState().set({ language: 'es' }));
    await waitFor(() => expect(route).toHaveBeenCalled());
    await waitFor(() => expect(result.current.loading).toBe(false));
    useSettings.getState().set({ language: 'system' });
  });

  it('sends no avoid list when every Route option is off', async () => {
    const { provider, route } = fakeProvider();
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, false, d));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(route.mock.calls[0]![0]).not.toHaveProperty('avoid');
  });

  it.each([
    ['unavailable', new RelayUnavailableError(undefined, 502)],
    ['no_route', new NoRouteError()],
    ['no_route', new ValhallaError(442, 'No path could be found for input')],
    ['unavailable', new ValhallaError(154, 'Path distance exceeds the max distance limit')],
    ['unavailable', new Error('boom')],
  ] as const)('maps errors to %s', async (expected, error) => {
    const { provider } = fakeProvider(async () => {
      throw error;
    });
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(expected);
    expect(result.current.data).toBeUndefined();
  });

  it('keeps the routes found so far and says why when the relay rate limits a round', async () => {
    const { provider, route } = fakeProvider(async (req) => {
      if (req.excludeLocations?.length) throw new RelayUnavailableError(undefined, 429);
      return [FAST];
    });
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeUndefined();
    expect(result.current.data?.recommendedId).toBe('fast');
    expect(result.current.data?.degraded).toBe(true);
    expect(result.current.data?.degradedReason).toBe('rate_limited');
    // No retry into a rate limit: the first request and the one round.
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('reports no_location without calling the relay', async () => {
    const { provider, route } = fakeProvider();
    const d = deps(provider, null);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, true, d));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('no_location');
    expect(route).not.toHaveBeenCalled();
  });

  it('retries after a failure', async () => {
    let fail = true;
    const { provider, route } = fakeProvider(async () => {
      if (fail) throw new RelayUnavailableError();
      return [FAST];
    });
    const d = deps(provider);
    const { result } = await renderHook(() => usePlannedRoutes(DEST, false, d));
    await waitFor(() => expect(result.current.error).toBe('unavailable'));

    fail = false;
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.data?.recommendedId).toBe('fast'));
    expect(result.current.error).toBeUndefined();
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('aborts the plan in flight when unmounted', async () => {
    let seen: AbortSignal | undefined;
    const { provider } = fakeProvider(
      () =>
        new Promise<Route[]>(() => {
          /* never settles */
        }),
    );
    const route = provider.route as jest.Mock<RouteProvider['route']>;
    route.mockImplementation((_req, signal) => {
      seen = signal;
      return new Promise<Route[]>(() => undefined);
    });
    const d = deps(provider);
    const { unmount } = await renderHook(() => usePlannedRoutes(DEST, false, d));
    await waitFor(() => expect(seen).toBeDefined());
    await unmount();
    expect(seen?.aborted).toBe(true);
  });
});

describe('classifyPlanError', () => {
  it('treats Valhalla no-route codes as no_route', () => {
    expect(classifyPlanError(new ValhallaError(171, 'No suitable edges'))).toBe('no_route');
    expect(classifyPlanError(new RelayUnavailableError(undefined, 429))).toBe('unavailable');
  });
});
