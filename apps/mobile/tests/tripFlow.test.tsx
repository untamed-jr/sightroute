import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place, Route, RouteRequest } from '@sightroute/core';
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import Home from '../src/app/index';
import NavigateScreen from '../src/app/navigate';
import RoutePreviewScreen from '../src/app/route';
import SearchScreen from '../src/app/search';
import { navStrings } from '../src/i18n/nav';
import { routingStrings } from '../src/i18n/routing';
import { usePlaces } from '../src/state/places';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';
import { eastRoute } from './navFixtures';

/*
 * The trip flow through the real screens and the real router: home → search → route preview →
 * navigation → end, and home → Drive → back. Only the edges are mocked: MapLibre, the relay,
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
const mockLocation = { started: false };
jest.mock('expo-location', () => {
  const granted = { status: 'granted', granted: true, canAskAgain: true };
  const here = { coords: { latitude: 0, longitude: 0, accuracy: 5 }, timestamp: 1 };
  return {
    PermissionStatus: { GRANTED: 'granted' },
    Accuracy: { Balanced: 3, BestForNavigation: 6 },
    ActivityType: { AutomotiveNavigation: 2 },
    getForegroundPermissionsAsync: jest.fn(async () => granted),
    requestForegroundPermissionsAsync: jest.fn(async () => granted),
    getLastKnownPositionAsync: jest.fn(async () => here),
    getCurrentPositionAsync: jest.fn(async () => here),
    watchPositionAsync: jest.fn(async () => ({ remove: () => undefined })),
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

/** Presses the destructive button of the "End trip?" confirmation. */
async function confirmEnd() {
  const alert = jest.spyOn(Alert, 'alert');
  await fireEvent.press(screen.getByRole('button', { name: navStrings.tripBar.endTripLabel }));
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

  it('home → Drive → back leaves the trip store clean', async () => {
    await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(screen.getByTestId('map-drive'));
    expect(screen).toHavePathname('/navigate');
    await waitFor(() => expect(useTrip.getState().driving).toBe(true));

    await act(async () => {
      router.back();
    });
    await waitFor(() => expect(screen).toHavePathname('/'));
    expectTripClean();
    expect(mockLocation.started).toBe(false);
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
});
