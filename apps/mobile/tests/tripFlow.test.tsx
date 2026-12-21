import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place, Route, RouteRequest } from '@sightroute/core';
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';
import * as TaskManager from 'expo-task-manager';

import Home from '../src/app/index';
import NavigateScreen from '../src/app/navigate';
import RoutePreviewScreen from '../src/app/route';
import SearchScreen from '../src/app/search';
import { navStrings } from '../src/i18n/nav';
import { routingStrings } from '../src/i18n/routing';
import { usePlaces } from '../src/state/places';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';
import { resetAutoDrive } from '../src/nav/useAutoDrive';
import { eastRoute, eastRouteWithStops } from './navFixtures';

/*
 * The trip flow through the real screens and the real router: home → search → route preview →
 * navigation → end, home → Drive → back, and Drive starting on its own at driving speed. Only the edges are mocked: MapLibre, the relay,
 * location, speech and audio. Checks that every screen leaves the shared trip store as it found
 * it.
 */

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@gorhom/bottom-sheet', () => ({
  __esModule: true,
  ...jest.requireActual<object>('@gorhom/bottom-sheet/mock'),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

type MockProps = { children?: import('react').ReactNode; [key: string]: unknown };
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const plain = ({ children }: MockProps) => React.createElement(View, null, children);
  const Camera = ({ ref }: MockProps & { ref?: import('react').Ref<unknown> }) => {
    React.useImperativeHandle(ref, () => ({ easeTo: () => undefined }));
    return null;
  };
  return {
    Map: plain,
    Camera,
    GeoJSONSource: plain,
    Layer: () => null,
    Images: () => null,
    NativeUserLocation: () => null,
  };
});

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined) }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  NotificationFeedbackType: { Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('../src/alerts/sounds', () => ({
  playAlertSound: jest.fn(),
  prepareAlertAudio: jest.fn(async () => undefined),
  releaseAlertAudio: jest.fn(),
  SOUND_DURATION_MS: { chime: 700, soft: 350 },
}));
// Camera data is ready and empty, so planning doesn't wait for it and the real loader never runs.
jest.mock('../src/data/useCameraIndex', () => {
  const { CameraIndex } = jest.requireActual<typeof import('@sightroute/core')>('@sightroute/core');
  const state = { index: new CameraIndex([]), cameras: [], status: 'ready' };
  return { useCameraIndex: () => state, getCameraIndex: () => state.index };
});
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));
const mockLocation: {
  started: boolean;
  /** The map home's position watch, to drive the phone around. */
  send?: (loc: unknown) => void;
} = { started: false };
jest.mock('expo-location', () => {
  const granted = { status: 'granted', granted: true, canAskAgain: true };
  const here = { coords: { latitude: 0, longitude: 0, accuracy: 5 }, timestamp: 1 };
  return {
    PermissionStatus: { GRANTED: 'granted' },
    Accuracy: { Balanced: 3, High: 4, BestForNavigation: 6 },
    ActivityType: { AutomotiveNavigation: 2 },
    getForegroundPermissionsAsync: jest.fn(async () => granted),
    requestForegroundPermissionsAsync: jest.fn(async () => granted),
    getLastKnownPositionAsync: jest.fn(async () => here),
    getCurrentPositionAsync: jest.fn(async () => here),
    watchPositionAsync: jest.fn(async (_options: unknown, callback: (loc: unknown) => void) => {
      mockLocation.send = callback;
      return { remove: () => undefined };
    }),
    hasStartedLocationUpdatesAsync: jest.fn(async () => mockLocation.started),
    startLocationUpdatesAsync: jest.fn(async () => {
      mockLocation.started = true;
    }),
    stopLocationUpdatesAsync: jest.fn(async () => {
      mockLocation.started = false;
    }),
  };
});

const ROUTE: Route = eastRoute('east', 2000);
const LIBRARY: Place = {
  id: 'lib',
  name: 'Main Library',
  label: 'Main Library, Oakland, CA',
  lat: ROUTE.shape[1]!.lat,
  lon: ROUTE.shape[1]!.lon,
};
const mockAutocomplete = jest.fn(async (_text: string, _near?: LatLng) => [LIBRARY]);
const mockRoute = jest.fn(async (_req: RouteRequest) => [ROUTE]);
jest.mock('../src/api/relay', () => {
  const actual = jest.requireActual<typeof import('../src/api/relay')>('../src/api/relay');
  return {
    ...actual,
    getRelayClient: () => ({
      autocomplete: mockAutocomplete,
      search: mockAutocomplete,
      route: mockRoute,
    }),
  };
});

/** The trip store as a fresh app has it. */
function expectTripClean() {
  const trip = useTrip.getState();
  expect({
    destination: trip.destination,
    planned: trip.planned,
    selectedRouteId: trip.selectedRouteId,
    privacy: trip.privacy,
    navigating: trip.navigating,
    driving: trip.driving,
  }).toEqual({
    destination: undefined,
    planned: undefined,
    selectedRouteId: undefined,
    privacy: true,
    navigating: false,
    driving: false,
  });
}

function Layout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

const routes = {
  _layout: Layout,
  index: Home,
  search: SearchScreen,
  route: RoutePreviewScreen,
  navigate: NavigateScreen,
};

// Real time, as the phone's fixes carry, so the detector's own clock agrees with them.
const START = Date.now();
let clock = START;
/** A little further north with each position (about 1 m per second of clock). */
const northOf = (at: number) => (at - START) / 1e8;
/** The map home gets `count` positions two seconds apart, at `speed` m/s. */
async function move(speed: number, count: number) {
  for (let i = 0; i < count; i++) {
    clock += 2_000;
    await act(async () =>
      mockLocation.send?.({
        coords: { latitude: northOf(clock), longitude: 0, accuracy: 5, speed },
        timestamp: clock,
      }),
    );
  }
}

/** The trip's location task gets `count` positions a second apart, at `speed` m/s. */
async function tripMove(speed: number, count: number) {
  const executor = jest.mocked(TaskManager.defineTask).mock.calls[0]![1] as (body: {
    data: unknown;
    error: null;
    executionInfo: unknown;
  }) => Promise<void>;
  for (let i = 0; i < count; i++) {
    clock += 1_000;
    await act(async () => {
      await executor({
        data: {
          locations: [
            {
              coords: {
                latitude: northOf(clock),
                longitude: 0,
                accuracy: 5,
                heading: 90,
                speed,
              },
              timestamp: clock,
            },
          ],
        },
        error: null,
        executionInfo: {},
      });
    });
  }
}

/** Presses the destructive button of the "End trip?" (or "End Drive mode?") confirmation. */
async function confirmEnd(label: string = navStrings.tripBar.endTripLabel) {
  const alert = jest.spyOn(Alert, 'alert');
  await fireEvent.press(screen.getByRole('button', { name: label }));
  const buttons = alert.mock.calls.at(-1)?.[2] as AlertButton[];
  await act(async () => {
    buttons.find((b) => b.style === 'destructive')?.onPress?.();
  });
  alert.mockRestore();
}

describe('trip flow', () => {
  beforeEach(() => {
    useSettings.getState().resetAll();
    useSettings.getState().set({ onboarded: true });
    usePlaces.getState().clearAll();
    useTrip.getState().clear();
    resetAutoDrive();
    mockLocation.started = false;
    mockAutocomplete.mockClear();
    mockRoute.mockClear();
  });

  it('home → search → route → navigate → end leaves the trip store clean', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    expectTripClean();

    await fireEvent.press(screen.getByTestId('map-search'));
    expect(screen).toHavePathname('/search');

    await fireEvent.changeText(screen.getByTestId('search-input'), 'library');
    await waitFor(() => expect(screen.getByText(LIBRARY.name)).toBeOnTheScreen());
    await fireEvent.press(screen.getByText(LIBRARY.name));
    expect(screen).toHavePathname('/route');
    expect(useTrip.getState().destination).toEqual(LIBRARY);

    // Plan with Privacy route off, so the trip store has something to reset.
    await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
    await fireEvent.press(screen.getByRole('switch', { name: routingStrings.route.privacyRoute }));
    await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('route-go'));
    expect(screen).toHavePathname('/navigate');
    await waitFor(() => expect(useTrip.getState().navigating).toBe(true));
    expect(useTrip.getState().selectedRouteId).toBe(ROUTE.id);
    expect(useTrip.getState().privacy).toBe(false);
    expect(mockRoute).toHaveBeenCalled();

    await confirmEnd();
    // The trip summary first, then back to the map.
    await fireEvent.press(await screen.findByTestId('trip-summary-done'));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expectTripClean();
    expect(mockLocation.started).toBe(false);
  });

  it('home → Drive (Siri, widget) → back leaves the trip store clean', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await act(async () => {
      router.push({ pathname: '/navigate', params: { mode: 'drive' } });
    });
    expect(screen).toHavePathname('/navigate');
    await waitFor(() => expect(useTrip.getState().driving).toBe(true));

    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/'));
    expectTripClean();
    expect(mockLocation.started).toBe(false);
  });

  it('Drive starts on its own at driving speed, and ended by hand it stays off until a stop', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await waitFor(() => expect(mockLocation.send).toBeDefined());

    await move(13, 4);
    await waitFor(() => expect(screen).toHavePathname('/navigate'));
    await waitFor(() => expect(useTrip.getState().driving).toBe(true));
    expect(screen.getByTestId('drive-auto-note')).toHaveTextContent(navStrings.drive.autoSubtitle);

    await confirmEnd(navStrings.tripBar.endDriveLabel);
    await fireEvent.press(await screen.findByTestId('trip-summary-done'));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expectTripClean();

    // Still moving: ending it by hand is not undone.
    await move(13, 6);
    expect(screen).toHavePathname('/');
    expect(useTrip.getState().driving).toBe(false);
  });

  it('an automatic Drive ends on its own once parked, and the next drive starts it again', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await waitFor(() => expect(mockLocation.send).toBeDefined());
    await move(13, 4);
    await waitFor(() => expect(useTrip.getState().driving).toBe(true));
    await waitFor(() => expect(mockLocation.started).toBe(true));

    // Driving, then a two-minute red light: still on.
    await tripMove(13, 5);
    await tripMove(0, 120);
    await tripMove(13, 5);
    expect(screen).toHavePathname('/navigate');
    expect(useTrip.getState().driving).toBe(true);

    // Parked for 2.5 minutes: straight back to the map, no summary to dismiss.
    await tripMove(0, 151);
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(screen.queryByTestId('trip-summary-done')).toBeNull();
    expectTripClean();
    await waitFor(() => expect(mockLocation.started).toBe(false));

    // Not paused: driving off again starts it again.
    await move(13, 4);
    await waitFor(() => expect(screen).toHavePathname('/navigate'));
    await waitFor(() => expect(useTrip.getState().driving).toBe(true));
  });

  it('backing out of navigation returns to the preview, and backing out of that clears the trip', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId('map-search'));
    await fireEvent.changeText(screen.getByTestId('search-input'), 'library');
    await waitFor(() => expect(screen.getByText(LIBRARY.name)).toBeOnTheScreen());
    await fireEvent.press(screen.getByText(LIBRARY.name));
    await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('route-go'));
    await waitFor(() => expect(useTrip.getState().navigating).toBe(true));

    // A back gesture from navigation: the trip stops, the preview is still there.
    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/route'));
    expect(useTrip.getState().navigating).toBe(false);
    expect(mockLocation.started).toBe(false);
    expect(useTrip.getState().destination).toEqual(LIBRARY);
    expect(screen.getByText(LIBRARY.name)).toBeOnTheScreen();

    // Back to search, then home: nothing of the trip is left.
    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/search'));
    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/'));
    expectTripClean();
  });

  it('a new search starts from a clean plan', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId('map-search'));
    await fireEvent.changeText(screen.getByTestId('search-input'), 'library');
    await waitFor(() => expect(screen.getByText(LIBRARY.name)).toBeOnTheScreen());
    await fireEvent.press(screen.getByText(LIBRARY.name));
    await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
    await fireEvent.press(screen.getByTestId('route-go'));
    await waitFor(() => expect(useTrip.getState().navigating).toBe(true));
    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/route'));
    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/search'));
    // Picking a place again: no plan or route from the earlier trip is carried over.
    await fireEvent.press(screen.getByText(LIBRARY.name));
    await waitFor(() => expect(screen).toHavePathname('/route'));
    const trip = useTrip.getState();
    expect(trip.planned).toBeUndefined();
    expect(trip.selectedRouteId).toBeUndefined();
  });

  describe('stops', () => {
    const GAS: Place = {
      id: 'gas',
      name: 'Corner Gas',
      label: 'Corner Gas, Oakland, CA',
      lat: 0,
      lon: ROUTE.shape[1]!.lon / 2,
    };
    const stopAt = (n: number): Place => ({
      ...GAS,
      id: `s${n}`,
      name: `Stop ${n}`,
      lat: n / 1000,
    });

    beforeEach(() => {
      mockAutocomplete.mockImplementation(async (text: string) =>
        text.startsWith('gas') ? [GAS] : [LIBRARY],
      );
    });

    it('route → Add stop → search → pick a place: back on the preview, planned through it', async () => {
      useTrip.getState().setDestination(LIBRARY);
      await renderRouter(routes, { initialUrl: '/route' });
      await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());

      await fireEvent.press(screen.getByTestId('route-add-stop'));
      expect(screen).toHavePathname('/search');
      expect(screen.getByPlaceholderText(routingStrings.search.stopPlaceholder)).toBeOnTheScreen();
      await fireEvent.changeText(screen.getByTestId('search-input'), 'gas');
      await waitFor(() => expect(screen.getByText(GAS.name)).toBeOnTheScreen());
      await fireEvent.press(screen.getByText(GAS.name));

      expect(screen).toHavePathname('/route');
      expect(useTrip.getState().destination).toEqual(LIBRARY);
      expect(useTrip.getState().stops).toEqual([GAS]);
      expect(screen.getByTestId('route-stop-0')).toHaveTextContent(GAS.name, { exact: false });
      await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
      expect(mockRoute.mock.calls.at(-1)![0].stops).toEqual([{ lat: GAS.lat, lon: GAS.lon }]);

      await fireEvent.press(
        screen.getByRole('button', { name: routingStrings.route.removeStop(GAS.name) }),
      );
      expect(useTrip.getState().stops).toEqual([]);
      // Back to the trip without stops: the plan made for it first is shown again.
      const calls = mockRoute.mock.calls.length;
      await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
      expect(mockRoute.mock.calls.length).toBe(calls);
      expect(mockRoute.mock.calls[0]![0]).not.toHaveProperty('stops');
    });

    it('reorders stops, and offers no more once the trip has 3', async () => {
      useTrip.getState().setDestination(LIBRARY);
      for (const n of [1, 2, 3]) useTrip.getState().addStop(stopAt(n));
      await renderRouter(routes, { initialUrl: '/route' });
      await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());

      expect(screen.getByTestId('route-add-stop')).toBeDisabled();
      expect(screen.getByText(routingStrings.route.stopsFull)).toBeOnTheScreen();
      await fireEvent.press(
        screen.getByRole('button', { name: routingStrings.route.moveStopUp('Stop 3') }),
      );
      expect(useTrip.getState().stops.map((s) => s.name)).toEqual(['Stop 1', 'Stop 3', 'Stop 2']);
      await fireEvent.press(
        screen.getByRole('button', { name: routingStrings.route.moveStopDown('Stop 1') }),
      );
      expect(useTrip.getState().stops.map((s) => s.name)).toEqual(['Stop 3', 'Stop 1', 'Stop 2']);
    });

    it('Go starts guidance through the stops', async () => {
      const legged = eastRouteWithStops([1000], 'legged', 2000);
      mockRoute.mockImplementation(async () => [legged]);
      useTrip.getState().setDestination(LIBRARY);
      useTrip.getState().addStop(GAS);
      await renderRouter(routes, { initialUrl: '/route' });
      await waitFor(() => expect(screen.getByTestId('route-go')).toBeEnabled());
      await fireEvent.press(screen.getByTestId('route-go'));
      expect(screen).toHavePathname('/navigate');
      await waitFor(() => expect(mockLocation.started).toBe(true));
      // The trip screen names the next stop under the turn banner.
      expect(screen.getByTestId('trip-next-stop')).toHaveTextContent(navStrings.nextStop(GAS.name));
      mockRoute.mockImplementation(async () => [ROUTE]);
    });
  });
});
