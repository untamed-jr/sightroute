import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Place, PlannedRoutes, ScoredRoute } from '@sightroute/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import RoutePreviewScreen from '../src/app/route';
import { mapStrings } from '../src/i18n/map';
import { routingStrings } from '../src/i18n/routing';
import type { PlannedRoutesState } from '../src/routing/usePlannedRoutes';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
const mockParams: { privacy?: string } = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
    useLocalSearchParams: () => mockParams,
    // The screen is always focused in these tests.
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('expo-location', () => ({
  PermissionStatus: { GRANTED: 'granted' },
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock('@maplibre/maplibre-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Map: ({ children }: { children?: unknown }) => <View testID="map">{children as never}</View>,
    Camera: () => null,
    // Keeps `data`, so tests can see what each source draws.
    GeoJSONSource: ({ children, id, data }: { children?: unknown; id: string; data: unknown }) => (
      <View testID={`source-${id}`} {...{ data }}>
        {children as never}
      </View>
    ),
    Layer: () => null,
    Images: () => null,
  };
});

// Two cameras with no recorded direction on the test routes' line: a plate reader and a speed
// camera.
jest.mock('../src/data/useCameraIndex', () => {
  const { CameraIndex } = jest.requireActual<typeof import('@sightroute/core')>('@sightroute/core');
  const cameras: import('@sightroute/core').Camera[] = [
    { id: 'alpr-1', lat: 0.5, lon: 0.5, type: 'alpr', directions: [] },
    { id: 'speed-1', lat: 0.6, lon: 0.6, type: 'speed', directions: [] },
  ];
  const state = { index: new CameraIndex(cameras), cameras, status: 'ready' };
  return { useCameraIndex: () => state };
});

const mockPlan = jest.fn<(dest: Place | undefined, privacy: boolean) => PlannedRoutesState>();
/** The rest of each call: the stops and whether planning is enabled. */
const mockPlanRest = jest.fn<(stops: readonly Place[], enabled: boolean) => void>();
jest.mock('../src/routing/usePlannedRoutes', () => {
  const { stopsKey } = jest.requireActual<typeof import('../src/state/trip')>('../src/state/trip');
  return {
    usePlannedRoutes: (
      dest: Place | undefined,
      privacy: boolean,
      _deps: unknown,
      stops: readonly Place[] = [],
      enabled = true,
    ) => {
      mockPlanRest(stops, enabled);
      // Planned for the stops asked for, unless a test says otherwise.
      return { stopsKey: stopsKey(stops), ...mockPlan(dest, privacy) };
    },
  };
});

const t = routingStrings.route;
const DEST: Place = {
  id: 'lib',
  name: 'Main Library',
  label: 'Main Library, Oakland, CA',
  lat: 1,
  lon: 1,
};

function route(id: string, minutes: number, cameraCount: number): ScoredRoute {
  return {
    id,
    shape: [
      { lat: 0, lon: 0 },
      { lat: 1, lon: 1 },
    ],
    distanceMeters: 8000,
    durationSeconds: minutes * 60,
    maneuvers: [],
    summary: '',
    hits: [],
    cameraCount,
  };
}

const PLAN: PlannedRoutes = {
  routes: [route('fast', 24, 3), route('private', 29, 0)],
  recommendedId: 'private',
  mode: 'privacy',
  avoidedCount: 3,
  unavoidableCount: 0,
  baselineCameraCount: 3,
};

const retry = jest.fn();

describe('route preview screen', () => {
  beforeEach(() => {
    useSettings.getState().resetAll();
    delete mockParams.privacy;
    useTrip.getState().clear();
    useTrip.getState().setDestination(DEST);
    mockPlan.mockReset();
    mockPlanRest.mockReset();
    retry.mockReset();
    jest.mocked(router.push).mockClear();
    jest.mocked(router.replace).mockClear();
    jest.mocked(router.back).mockClear();
  });

  it('shows the destination, defaults Privacy route to the setting and re-plans on toggle', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(screen.getByText(DEST.name)).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.attribution)).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: mapStrings.poweredBy })).toBeOnTheScreen();
    expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
    expect(screen.getByRole('switch', { name: t.privacyRoute })).toBeChecked();
    expect(screen.getByText('Avoids 3 of 3 cameras · +5 min')).toBeOnTheScreen();
    expect(screen.getByTestId('route-options').props).toMatchObject({
      accessibilityRole: 'radiogroup',
      accessibilityLabel: t.listLabel,
    });

    await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
    expect(mockPlan).toHaveBeenLastCalledWith(DEST, false);
  });

  it('remembers the last Privacy route choice for the next route preview', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    const first = await render(<RoutePreviewScreen />);
    await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
    expect(useSettings.getState().privacyRouteDefault).toBe(false);
    await first.unmount();

    useTrip.getState().setDestination(DEST);
    await render(<RoutePreviewScreen />);
    expect(screen.getByRole('switch', { name: t.privacyRoute })).not.toBeChecked();
    expect(mockPlan).toHaveBeenLastCalledWith(DEST, false);

    await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
    expect(useSettings.getState().privacyRouteDefault).toBe(true);
  });

  it('starts with Privacy route on when a shortcut asked for it, without changing the saved choice', async () => {
    useSettings.getState().set({ privacyRouteDefault: false });
    mockParams.privacy = '1';
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
    expect(screen.getByRole('switch', { name: t.privacyRoute })).toBeChecked();
    expect(useSettings.getState().privacyRouteDefault).toBe(false);
  });

  it('draws the camera types Map layers shows, and counts the ones that alert', async () => {
    useSettings.getState().set({ mapCameraTypes: ['speed'] });
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(within(screen.getByTestId('route-card-private')).getByText('2 cameras')).toBeTruthy();
    const drawn = screen.getByTestId('source-route-cameras-points').props.data as {
      features: { properties: { id: string } }[];
    };
    expect(drawn.features.map((f) => f.properties.id)).toEqual(['speed-1']);
  });

  it('starts with Privacy route off when the setting is off', async () => {
    useSettings.getState().set({ privacyRouteDefault: false });
    mockPlan.mockImplementation(() => ({ loading: true, retry }));
    await render(<RoutePreviewScreen />);
    expect(mockPlan).toHaveBeenLastCalledWith(DEST, false);
    expect(screen.getByTestId('route-skeleton')).toBeOnTheScreen();
    expect(screen.getByTestId('route-go')).toBeDisabled();
  });

  it('Go saves the plan and the selected route, then opens navigation', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    await fireEvent.press(screen.getByTestId('route-card-fast'));
    await fireEvent.press(screen.getByTestId('route-go'));

    const trip = useTrip.getState();
    expect(trip.planned).toBe(PLAN);
    // The driver picked the fastest route over the Privacy route: reroutes follow that pick.
    expect(trip.privacy).toBe(false);
    expect(trip.selectedRouteId).toBe('fast');
    expect(router.push).toHaveBeenCalledWith('/navigate');
  });

  it('Go keeps rerouting around cameras on the Privacy route', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    await fireEvent.press(screen.getByTestId('route-go'));
    expect(useTrip.getState().privacy).toBe(true);
    expect(useTrip.getState().selectedRouteId).toBe('private');
  });

  it('Go records the Privacy choice the plan was made with', async () => {
    // The switch says on, but the plan on screen was made with it off (it has just been
    // toggled and the new plan isn't in yet): reroutes must follow the plan being driven.
    mockPlan.mockImplementation(() => ({
      data: { ...PLAN, mode: 'fastest', recommendedId: 'fast' },
      loading: false,
      retry,
    }));
    await render(<RoutePreviewScreen />);
    expect(screen.getByRole('switch', { name: t.privacyRoute })).toBeChecked();
    await fireEvent.press(screen.getByTestId('route-go'));
    expect(useTrip.getState().privacy).toBe(false);
  });

  it('forgets the destination when the route preview closes', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    const view = await render(<RoutePreviewScreen />);
    await view.unmount();
    expect(useTrip.getState().destination).toBeUndefined();
  });

  it.each([
    ['unavailable', t.unavailableTitle],
    ['no_route', t.noRouteTitle],
    ['no_location', t.noLocationTitle],
  ] as const)('shows the %s state', async (error, title) => {
    mockPlan.mockImplementation(() => ({ error, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(screen.getByText(title)).toBeOnTheScreen();
    expect(screen.getByTestId('route-go')).toBeDisabled();
  });

  it('retries when routing is unavailable, and asks for location on no_location', async () => {
    mockPlan.mockImplementation(() => ({ error: 'unavailable', loading: false, retry }));
    await render(<RoutePreviewScreen />);
    await fireEvent.press(screen.getByText(t.retry));
    expect(retry).toHaveBeenCalledTimes(1);

    mockPlan.mockImplementation(() => ({ error: 'no_location', loading: false, retry }));
    await render(<RoutePreviewScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText(t.turnOnLocation));
    });
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it('offers Try again when the search for a Privacy route stopped early', async () => {
    mockPlan.mockImplementation(() => ({
      data: { ...PLAN, degraded: true, degradedReason: 'rate_limited' },
      loading: false,
      retry,
    }));
    await render(<RoutePreviewScreen />);
    expect(screen.getByText(t.degradedTitle)).toBeOnTheScreen();
    expect(screen.getByText(t.degradedBodyRateLimited)).toBeOnTheScreen();
    // The routes found so far stay usable.
    expect(screen.getByTestId('route-go')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('route-retry-degraded'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('offers no Try again when the plan finished', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(screen.queryByTestId('route-retry-degraded')).toBeNull();
    expect(screen.queryByText(t.retry)).toBeNull();
  });

  describe('route comparison', () => {
    const c = routingStrings.compare;
    const FASTEST_PLAN: PlannedRoutes = {
      ...PLAN,
      routes: [route('fast', 24, 3)],
      recommendedId: 'fast',
      mode: 'fastest',
      avoidedCount: 0,
      unavoidableCount: 3,
    };

    it('shows the fastest and Privacy routes side by side, and either can be picked', async () => {
      mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
      await render(<RoutePreviewScreen />);
      // Both test routes run past both test cameras.
      const fastest = screen.getByTestId('compare-fastest');
      const privacy = screen.getByTestId('compare-privacy');
      expect(within(fastest).getByText(c.fastest)).toBeTruthy();
      expect(within(privacy).getByText(c.privacy)).toBeTruthy();
      expect(within(privacy).getByText('+5 min')).toBeTruthy();
      expect(fastest.props.accessibilityLabel).toContain('Fastest · 24 min · 2 cameras');
      expect(fastest.props.accessibilityLabel).toContain('1 plate reader, 1 speed camera');
      expect(privacy.props.accessibilityLabel).toContain('Privacy · 29 min · 2 cameras (+5 min)');
      expect(privacy).toBeChecked();

      await fireEvent.press(fastest);
      expect(screen.getByTestId('compare-fastest')).toBeChecked();
      expect(screen.getByTestId('route-card-fast')).toBeChecked();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(useTrip.getState().selectedRouteId).toBe('fast');
      expect(useTrip.getState().privacy).toBe(false);
    });

    it('with Privacy route off, plans the Privacy route only when asked', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy
          ? { data: PLAN, loading: false, retry }
          : { data: FASTEST_PLAN, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      expect(mockPlan.mock.calls.every(([, privacy]) => privacy === false)).toBe(true);
      expect(screen.getByTestId('compare-fastest')).toBeOnTheScreen();
      expect(screen.queryByTestId('compare-privacy')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
      expect(screen.getByTestId('compare-privacy')).toBeOnTheScreen();
      // Comparing is a one-off: the switch and the saved default stay off, and the fastest
      // route stays selected until the driver picks the other one.
      expect(screen.getByRole('switch', { name: t.privacyRoute })).not.toBeChecked();
      expect(useSettings.getState().privacyRouteDefault).toBe(false);
      expect(screen.getByTestId('compare-fastest')).toBeChecked();
      expect(screen.queryByRole('button', { name: c.compareButton })).toBeNull();

      await fireEvent.press(screen.getByTestId('compare-privacy'));
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(useTrip.getState().selectedRouteId).toBe('private');
      expect(useTrip.getState().privacy).toBe(true);
    });

    it('keeps the fastest route on screen while the Privacy route is found', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy ? { loading: true, retry } : { data: FASTEST_PLAN, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      expect(screen.getByText(c.comparing)).toBeOnTheScreen();
      expect(screen.getByTestId('compare-fastest')).toBeOnTheScreen();
      expect(screen.getByTestId('route-card-fast')).toBeOnTheScreen();
    });

    it('keeps the fastest route if the Privacy route can’t be found, and can try again', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy
          ? { error: 'unavailable', loading: false, retry }
          : { data: FASTEST_PLAN, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      expect(screen.getByText(c.compareFailed)).toBeOnTheScreen();
      expect(screen.getByTestId('route-card-fast')).toBeOnTheScreen();
      expect(screen.getByTestId('route-go')).toBeEnabled();
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      expect(retry).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(useTrip.getState().selectedRouteId).toBe('fast');
      expect(useTrip.getState().privacy).toBe(false);
    });

    it('stops comparing when the Privacy route switch is turned off again', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy
          ? { data: PLAN, loading: false, retry }
          : { data: FASTEST_PLAN, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
      await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, false);
      expect(screen.getByRole('button', { name: c.compareButton })).toBeOnTheScreen();
    });

    it('with the switch off, Go keeps reroutes off the Privacy plan when it is the fastest route', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      const same: PlannedRoutes = { ...PLAN, recommendedId: 'fast' };
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy
          ? { data: same, loading: false, retry }
          : { data: FASTEST_PLAN, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      expect(screen.getByText(c.samePrivacy)).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(useTrip.getState().selectedRouteId).toBe('fast');
      // The driver chose no Privacy route: reroutes don't go around cameras.
      expect(useTrip.getState().privacy).toBe(false);
    });

    it('drops the comparison and the old fastest plan when a stop is added', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      mockPlan.mockImplementation((_dest, privacy) => {
        if (useTrip.getState().stops.length > 0) return { loading: true, retry };
        return privacy ? { loading: true, retry } : { data: FASTEST_PLAN, loading: false, retry };
      });
      await render(<RoutePreviewScreen />);
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      expect(screen.getByText(c.comparing)).toBeOnTheScreen();

      await act(async () => {
        useTrip.getState().addStop({ id: 'gas', name: 'Gas', label: 'Gas', lat: 0.5, lon: 0.5 });
      });
      // The plan before the stop never visits it: it is neither shown nor drivable.
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, false);
      expect(screen.queryByTestId('route-card-fast')).toBeNull();
      expect(screen.getByTestId('route-skeleton')).toBeOnTheScreen();
      expect(screen.getByTestId('route-go')).toBeDisabled();
    });

    it('drops the old fastest plan when the plan for a new stop fails', async () => {
      useSettings.getState().set({ privacyRouteDefault: false });
      mockPlan.mockImplementation((_dest, privacy) => {
        if (useTrip.getState().stops.length > 0)
          return { error: 'unavailable', loading: false, retry };
        return privacy ? { loading: true, retry } : { data: FASTEST_PLAN, loading: false, retry };
      });
      await render(<RoutePreviewScreen />);
      await fireEvent.press(screen.getByRole('button', { name: c.compareButton }));
      await act(async () => {
        useTrip.getState().addStop({ id: 'gas', name: 'Gas', label: 'Gas', lat: 0.5, lon: 0.5 });
      });
      expect(screen.queryByTestId('route-card-fast')).toBeNull();
      expect(screen.getByText(t.unavailableTitle)).toBeOnTheScreen();
      expect(screen.getByTestId('route-go')).toBeDisabled();
    });

    it('says so when the fastest route is already the Privacy route', async () => {
      mockPlan.mockImplementation(() => ({
        data: { ...PLAN, recommendedId: 'fast' },
        loading: false,
        retry,
      }));
      await render(<RoutePreviewScreen />);
      expect(screen.getByText(c.samePrivacy)).toBeOnTheScreen();
      expect(screen.queryByTestId('compare-privacy')).toBeNull();
    });
  });

  it('plans nothing while the trip is being driven, as each stop reached changes the stops', async () => {
    const gas: Place = { id: 'gas', name: 'Gas', label: 'Gas', lat: 0.5, lon: 0.5 };
    useTrip.getState().addStop(gas);
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(mockPlanRest).toHaveBeenLastCalledWith([gas], true);

    await act(async () => useTrip.getState().setNavigating(true));
    await act(async () => useTrip.getState().reachStop());
    expect(mockPlanRest).toHaveBeenLastCalledWith([], false);
  });

  it('never starts a plan made for other stops than the trip has', async () => {
    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry, stopsKey: 'other' }));
    await render(<RoutePreviewScreen />);
    expect(screen.getByTestId('route-go')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('route-go'));
    expect(router.push).not.toHaveBeenCalled();
    expect(useTrip.getState().planned).toBeUndefined();
  });

  describe('after a stop edit (Geoapify credits)', () => {
    const gas: Place = { id: 'gas', name: 'Gas', label: 'Gas', lat: 0.5, lon: 0.5 };
    const FASTEST: PlannedRoutes = {
      ...PLAN,
      routes: [route('fast', 24, 3)],
      recommendedId: 'fast',
      mode: 'fastest',
      avoidedCount: 0,
      unavoidableCount: 3,
    };
    const byPrivacy = (_dest: Place | undefined, privacy: boolean): PlannedRoutesState =>
      privacy ? { data: PLAN, loading: false, retry } : { data: FASTEST, loading: false, retry };
    const addGas = () =>
      act(async () => {
        useTrip.getState().addStop(gas);
      });
    const privacyCalls = () => mockPlan.mock.calls.filter(([, privacy]) => privacy).length;

    it('plans only the fastest route, with the Privacy route switch on', async () => {
      mockPlan.mockImplementation(byPrivacy);
      await render(<RoutePreviewScreen />);
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
      await addGas();
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, false);
      expect(screen.getByRole('switch', { name: t.privacyRoute })).toBeChecked();
      expect(
        screen.getByRole('button', { name: routingStrings.compare.compareButton }),
      ).toBeOnTheScreen();
    });

    it('plans the Privacy route once the driver asks to compare', async () => {
      mockPlan.mockImplementation(byPrivacy);
      await render(<RoutePreviewScreen />);
      await addGas();
      await fireEvent.press(
        screen.getByRole('button', { name: routingStrings.compare.compareButton }),
      );
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
      expect(screen.getByTestId('compare-privacy')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(useTrip.getState().selectedRouteId).toBe('private');
      expect(useTrip.getState().privacy).toBe(true);
    });

    it('plans the Privacy route at Go, then starts it', async () => {
      mockPlan.mockImplementation(byPrivacy);
      await render(<RoutePreviewScreen />);
      await addGas();
      const before = privacyCalls();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(privacyCalls()).toBeGreaterThan(before);
      expect(router.push).toHaveBeenCalledWith('/navigate');
      const trip = useTrip.getState();
      expect(trip.planned).toBe(PLAN);
      expect(trip.selectedRouteId).toBe('private');
      expect(trip.privacy).toBe(true);
    });

    it('at Go, waits past the render before the Privacy plan starts', async () => {
      // The real planner answers with its last result for one render after its inputs change.
      let lagged = false;
      mockPlan.mockImplementation((dest, privacy) => {
        if (privacy && !lagged) {
          lagged = true;
          return { data: FASTEST, loading: false, retry };
        }
        return byPrivacy(dest, privacy);
      });
      await render(<RoutePreviewScreen />);
      lagged = true;
      await addGas();
      lagged = false;
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(router.push).not.toHaveBeenCalled();
      // The planner's next render (here, any re-render) has the Privacy plan.
      await act(async () =>
        useSettings.getState().set({ mapCameraTypes: [...useSettings.getState().mapCameraTypes] }),
      );
      expect(router.push).toHaveBeenCalledWith('/navigate');
      expect(useTrip.getState().privacy).toBe(true);
    });

    it('stays on the preview if the Privacy route at Go can’t be found', async () => {
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy
          ? { error: 'unavailable', loading: false, retry }
          : { data: FASTEST, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      await addGas();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.getByText(t.unavailableTitle)).toBeOnTheScreen();
    });

    it('waits for the driver while the Privacy route at Go is found', async () => {
      mockPlan.mockImplementation((_dest, privacy) =>
        privacy ? { loading: true, retry } : { data: FASTEST, loading: false, retry },
      );
      await render(<RoutePreviewScreen />);
      await addGas();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.getByTestId('route-go')).toBeDisabled();
    });

    it('at Go during a comparison still being found, waits for the Privacy route', async () => {
      let privacyReady = false;
      mockPlan.mockImplementation((dest, privacy) =>
        privacy && !privacyReady ? { loading: true, retry } : byPrivacy(dest, privacy),
      );
      await render(<RoutePreviewScreen />);
      await addGas();
      await fireEvent.press(
        screen.getByRole('button', { name: routingStrings.compare.compareButton }),
      );
      expect(screen.getByTestId('route-go')).toBeEnabled();
      await fireEvent.press(screen.getByTestId('route-go'));
      // Not the fastest plan kept on screen: the switch is on.
      expect(router.push).not.toHaveBeenCalled();
      privacyReady = true;
      await act(async () =>
        useSettings.getState().set({ mapCameraTypes: [...useSettings.getState().mapCameraTypes] }),
      );
      expect(router.push).toHaveBeenCalledWith('/navigate');
      expect(useTrip.getState().privacy).toBe(true);
      expect(useTrip.getState().selectedRouteId).toBe('private');
    });

    it('at Go after a comparison failed, tries the Privacy route again instead of the fastest', async () => {
      let fail = true;
      const again = jest.fn(() => {
        fail = false;
      });
      mockPlan.mockImplementation((dest, privacy) => {
        if (!privacy) return { data: FASTEST, loading: false, retry: again };
        return fail
          ? { error: 'unavailable', loading: false, retry: again }
          : { data: PLAN, loading: false, retry: again };
      });
      await render(<RoutePreviewScreen />);
      await addGas();
      await fireEvent.press(
        screen.getByRole('button', { name: routingStrings.compare.compareButton }),
      );
      expect(screen.getByText(routingStrings.compare.compareFailed)).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(again).toHaveBeenCalled();
      await act(async () =>
        useSettings.getState().set({ mapCameraTypes: [...useSettings.getState().mapCameraTypes] }),
      );
      expect(useTrip.getState().planned).toBe(PLAN);
      expect(useTrip.getState().privacy).toBe(true);
    });

    it('forgets a Go it was waiting on once the switch or the stops change', async () => {
      let privacyReady = false;
      mockPlan.mockImplementation((dest, privacy) =>
        privacy && !privacyReady ? { loading: true, retry } : byPrivacy(dest, privacy),
      );
      await render(<RoutePreviewScreen />);
      await addGas();
      await fireEvent.press(screen.getByTestId('route-go'));
      // Off and on again: a new choice, not the Go from before.
      await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
      await fireEvent.press(screen.getByRole('switch', { name: t.privacyRoute }));
      await fireEvent.press(screen.getByTestId('route-go'));
      await act(async () => useTrip.getState().removeStop(0));
      await addGas();
      privacyReady = true;
      await act(async () =>
        useSettings.getState().set({ mapCameraTypes: [...useSettings.getState().mapCameraTypes] }),
      );
      expect(router.push).not.toHaveBeenCalled();
    });

    it('plans the Privacy route again once the stops are gone', async () => {
      mockPlan.mockImplementation(byPrivacy);
      await render(<RoutePreviewScreen />);
      await addGas();
      await act(async () => useTrip.getState().removeStop(0));
      expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
    });
  });

  it('opened from a link, plans nothing until the driver taps Show routes', async () => {
    useTrip.getState().setDestination(DEST, { planOnTap: true });
    mockParams.privacy = '1';
    mockPlan.mockImplementation(() => ({ loading: false, retry }));
    await render(<RoutePreviewScreen />);
    // Planning sends the phone's location and the destination to the relay: not on a link alone.
    expect(mockPlanRest.mock.calls.every(([, enabled]) => !enabled)).toBe(true);
    expect(screen.getByText(DEST.name)).toBeOnTheScreen();
    expect(screen.getByText(t.showRoutesBody)).toBeOnTheScreen();
    expect(screen.getByTestId('route-go')).toBeDisabled();
    expect(screen.queryByTestId('route-skeleton')).toBeNull();

    mockPlan.mockImplementation(() => ({ data: PLAN, loading: false, retry }));
    await fireEvent.press(screen.getByRole('button', { name: t.showRoutes }));
    expect(mockPlanRest).toHaveBeenLastCalledWith([], true);
    expect(mockPlan).toHaveBeenLastCalledWith(DEST, true);
    expect(screen.getByTestId('route-go')).toBeEnabled();
    expect(screen.queryByRole('button', { name: t.showRoutes })).toBeNull();
  });

  it('goes back when opened without a destination', async () => {
    useTrip.getState().clear();
    mockPlan.mockImplementation(() => ({ loading: false, retry }));
    await render(<RoutePreviewScreen />);
    expect(router.back).toHaveBeenCalled();
    expect(screen.queryByTestId('route-panel')).toBeNull();
  });
});
