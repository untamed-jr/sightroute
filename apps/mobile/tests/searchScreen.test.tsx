import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place, PlaceCategory } from '@sightroute/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, Dimensions, type AlertButton } from 'react-native';
import { RelayUnavailableError } from '../src/api/relay';
import SearchScreen from '../src/app/search';
import { setLanguagePreference } from '../src/i18n/language';
import { mapStrings } from '../src/i18n/map';
import { routingStrings } from '../src/i18n/routing';
import { usePlaces } from '../src/state/places';
import { useTrip } from '../src/state/trip';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
const mockSearchParams: { stop?: string } = {};
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockSearchParams,
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('expo-location', () => ({
  PermissionStatus: { GRANTED: 'granted' },
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
  getLastKnownPositionAsync: jest.fn(async () => ({
    coords: { latitude: 37.774929, longitude: -122.419416 },
  })),
  getCurrentPositionAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
}));

jest.mock('@maplibre/maplibre-react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Map: ({ children }: { children?: import('react').ReactNode }) =>
      React.createElement(View, { testID: 'search-map' }, children),
    Camera: () => null,
  };
});

type SearchFn = (text: string, near?: LatLng, signal?: AbortSignal) => Promise<Place[]>;
type PlacesFn = (category: PlaceCategory, near: LatLng, signal?: AbortSignal) => Promise<Place[]>;
const mockAutocomplete = jest.fn<SearchFn>();
const mockSearch = jest.fn<SearchFn>();
const mockPlaces = jest.fn<PlacesFn>();
type BusinessesFn = (
  text: string,
  near: LatLng,
  options?: { fallback?: boolean },
  signal?: AbortSignal,
) => Promise<Place[] | null>;
const mockBusinesses = jest.fn<BusinessesFn>();
jest.mock('../src/api/relay', () => {
  const actual = jest.requireActual<typeof import('../src/api/relay')>('../src/api/relay');
  return {
    ...actual,
    getRelayClient: () => ({
      autocomplete: mockAutocomplete,
      search: mockSearch,
      places: mockPlaces,
      businesses: mockBusinesses,
    }),
  };
});

const t = routingStrings.search;
const CAFE: Place = {
  id: 'cafe',
  name: 'Blue Cafe',
  label: 'Blue Cafe, Oakland, CA',
  lat: 37.8,
  lon: -122.27,
};
const HOME: Place = {
  id: 'home',
  name: '1 Elm St',
  label: '1 Elm St, Oakland, CA',
  lat: 37.81,
  lon: -122.26,
};

describe('search screen', () => {
  beforeEach(() => {
    mockAutocomplete.mockReset();
    mockSearch.mockReset();
    mockPlaces.mockReset();
    mockBusinesses.mockReset();
    // A relay without business search, unless a test says otherwise.
    mockBusinesses.mockImplementation(async () => null);
    usePlaces.getState().clearAll();
    useTrip.getState().clear();
    delete mockSearchParams.stop;
    jest.mocked(router.push).mockClear();
  });

  it('adds a stop without saving it to recent searches', async () => {
    // docs/privacy-data-flows.md: stops live with the trip and are never saved.
    useTrip.getState().setDestination(HOME);
    mockSearchParams.stop = '1';
    mockAutocomplete.mockImplementation(async () => [CAFE]);
    await render(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'blue ca');
    await waitFor(() => expect(screen.getByText(CAFE.name)).toBeOnTheScreen());
    await fireEvent.press(screen.getByText(CAFE.name));
    expect(useTrip.getState().stops).toEqual([CAFE]);
    expect(usePlaces.getState().recents).toEqual([]);
  });

  it('shows business results with kind, distance and address, and credits their sources', async () => {
    const taqueria: Place = {
      id: 'overture:1',
      name: 'Rosa Taqueria',
      label: 'Rosa Taqueria, 5 Mission St, San Francisco, CA 94105',
      address: '5 Mission St, San Francisco, CA 94105',
      category: 'mexican_restaurant',
      source: 'overture',
      lat: 37.7749,
      lon: -122.4194,
    };
    const tomtom: Place = {
      ...taqueria,
      id: 'tomtom:2',
      name: 'Rosa Tacos',
      category: 'restaurant',
      source: 'tomtom',
      lat: 37.79,
    };
    mockAutocomplete.mockImplementation(async () => [CAFE]);
    mockBusinesses.mockImplementation(async (_t, _n, options) =>
      options?.fallback ? [taqueria, tomtom] : [taqueria],
    );
    await render(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'rosa');
    await waitFor(() => expect(screen.getByText('Rosa Taqueria')).toBeOnTheScreen());
    expect(
      screen.getByText(/^Mexican restaurant · .+ · 5 Mission St, San Francisco, CA 94105$/),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('overture-attribution')).toBeOnTheScreen();
    expect(screen.queryByTestId('tomtom-attribution')).toBeNull();
    // Once typing pauses, a thin answer may bring TomTom results, and its credit with them.
    await waitFor(() => expect(screen.getByText('Rosa Tacos')).toBeOnTheScreen(), {
      timeout: 3000,
    });
    expect(screen.getByTestId('tomtom-attribution')).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.searchByTomtom)).toBeOnTheScreen();
  });

  it('names a business result’s kind in the app’s language', async () => {
    const station: Place = {
      id: 'overture:3',
      name: 'Rosa Fuel',
      label: 'Rosa Fuel, 9 Mission St',
      address: '9 Mission St',
      category: 'gas_station',
      source: 'overture',
      lat: 37.7749,
      lon: -122.4194,
    };
    mockAutocomplete.mockImplementation(async () => []);
    mockBusinesses.mockImplementation(async () => [station]);
    await act(async () => setLanguagePreference('es'));
    try {
      await render(<SearchScreen />);
      await fireEvent.changeText(screen.getByTestId('search-input'), 'rosa');
      await waitFor(() => expect(screen.getByText('Rosa Fuel')).toBeOnTheScreen());
      expect(screen.getByText(/^Gasolinera · .+ · 9 Mission St$/)).toBeOnTheScreen();
    } finally {
      await act(async () => setLanguagePreference('system'));
    }
  });

  it('shows Home, Work and recent searches before typing', async () => {
    usePlaces.getState().setHome(HOME);
    usePlaces.getState().addRecent(CAFE);
    await render(<SearchScreen />);
    expect(screen.getByText(t.home)).toBeOnTheScreen();
    expect(screen.getByText(HOME.label)).toBeOnTheScreen();
    expect(screen.getByText(t.work)).toBeOnTheScreen();
    expect(screen.getByText(t.setWorkHint)).toBeOnTheScreen();
    expect(screen.getByText(t.recents)).toBeOnTheScreen();
    expect(screen.getByText(CAFE.name)).toBeOnTheScreen();
    expect(mockAutocomplete).not.toHaveBeenCalled();
  });

  it('searches near the user, and selecting a result opens the route preview', async () => {
    mockAutocomplete.mockImplementation(async () => [CAFE]);
    await render(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'blue ca');
    await waitFor(() => expect(screen.getByText(CAFE.name)).toBeOnTheScreen());
    expect(mockAutocomplete).toHaveBeenCalledTimes(1);
    expect(mockAutocomplete.mock.calls[0]![0]).toBe('blue ca');
    expect(mockAutocomplete.mock.calls[0]![1]).toEqual({ lat: 37.774929, lon: -122.419416 });
    // Geoapify's free plan asks for its credit beside the results it finds.
    expect(screen.getByRole('link', { name: mapStrings.poweredBy })).toBeOnTheScreen();

    await fireEvent.press(screen.getByText(CAFE.name));
    expect(usePlaces.getState().recents[0]).toEqual(CAFE);
    expect(useTrip.getState().destination).toEqual(CAFE);
    expect(router.push).toHaveBeenCalledWith('/route');
  });

  it('long-pressing a result offers to set it as Home or Work', async () => {
    mockAutocomplete.mockImplementation(async () => [CAFE]);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'blue');
    await waitFor(() => expect(screen.getByText(CAFE.name)).toBeOnTheScreen());

    await fireEvent(screen.getByTestId('result-0'), 'longPress');
    const buttons = alert.mock.calls[0]![2] as AlertButton[];
    await act(async () => buttons.find((b) => b.text === t.setAsWork)?.onPress?.());
    expect(usePlaces.getState().work).toEqual(CAFE);
    alert.mockRestore();
  });

  it('lists nearby places of a category with their distance, and opens one as a route', async () => {
    const STATION: Place = {
      id: 'gas-1',
      name: 'Shell',
      label: 'Shell, 1298 Mission St, San Francisco, CA',
      lat: 37.7765,
      lon: -122.4155,
      category: 'gas',
    };
    mockPlaces.mockImplementation(async () => [STATION]);
    await render(<SearchScreen />);
    const chip = screen.getByRole('button', { name: t.categories.gas });
    expect(screen.getByRole('button', { name: t.categories.ev_charging })).toBeOnTheScreen();
    await fireEvent.press(chip);
    await waitFor(() => expect(screen.getByText(STATION.name)).toBeOnTheScreen());
    expect(mockPlaces).toHaveBeenCalledWith(
      'gas',
      { lat: 37.774929, lon: -122.419416 },
      expect.anything(),
    );
    expect(
      screen.getByRole('button', { name: t.categories.gas, selected: true }),
    ).toBeOnTheScreen();
    expect(screen.getByText(`0.2 mi · ${STATION.label}`)).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: mapStrings.poweredBy })).toBeOnTheScreen();
    // Home and Work give way to the list.
    expect(screen.queryByText(t.home)).toBeNull();

    await fireEvent.press(screen.getByText(STATION.name));
    expect(useTrip.getState().destination).toEqual(STATION);
    expect(router.push).toHaveBeenCalledWith('/route');
  });

  it('says when no places of a category are nearby, and the chip toggles back', async () => {
    mockPlaces.mockImplementation(async () => []);
    await render(<SearchScreen />);
    await fireEvent.press(screen.getByRole('button', { name: t.categories.coffee }));
    await waitFor(() => expect(screen.getByText(t.categoryEmpty)).toBeOnTheScreen());
    await fireEvent.press(screen.getByRole('button', { name: t.categories.coffee }));
    expect(screen.getByText(t.home)).toBeOnTheScreen();
  });

  it('offers a retry when category search is unavailable', async () => {
    mockPlaces.mockImplementationOnce(async () => {
      throw new RelayUnavailableError(undefined, 502);
    });
    mockPlaces.mockImplementation(async () => [CAFE]);
    await render(<SearchScreen />);
    await fireEvent.press(screen.getByRole('button', { name: t.categories.food }));
    await waitFor(() => expect(screen.getByTestId('category-unavailable')).toBeOnTheScreen());
    await fireEvent.press(screen.getByTestId('category-retry'));
    await waitFor(() => expect(screen.getByText(CAFE.name)).toBeOnTheScreen());
    expect(mockPlaces).toHaveBeenCalledTimes(2);
  });

  it('shows "Search is temporarily unavailable" with a retry', async () => {
    mockAutocomplete.mockImplementationOnce(async () => {
      throw new RelayUnavailableError(undefined, 502);
    });
    mockAutocomplete.mockImplementation(async () => [CAFE]);
    await render(<SearchScreen />);
    await fireEvent.changeText(screen.getByTestId('search-input'), 'blue');
    await waitFor(() => expect(screen.getByText(t.unavailableTitle)).toBeOnTheScreen());

    await fireEvent.press(screen.getByTestId('search-retry'));
    await waitFor(() => expect(screen.getByText(CAFE.name)).toBeOnTheScreen());
    expect(mockAutocomplete).toHaveBeenCalledTimes(2);
  });
});

describe('search screen layout', () => {
  const initial = Dimensions.get('window');
  async function setWindow(width: number, height: number) {
    await act(async () => {
      Dimensions.set({
        window: { width, height, scale: 2, fontScale: 1 },
        screen: { width, height, scale: 2, fontScale: 1 },
      });
    });
  }

  beforeEach(() => {
    usePlaces.getState().clearAll();
  });
  afterEach(async () => {
    await setWindow(initial.width, initial.height);
  });

  it('fills a phone screen, with no map behind it', async () => {
    await setWindow(393, 852);
    await render(<SearchScreen />);
    // Top-anchored and full-window, so a keyboard opening can't push the field off screen.
    expect(screen.getByTestId('adaptive-shell-map')).toContainElement(
      screen.getByTestId('search-input'),
    );
    expect(screen.getByTestId('adaptive-shell-map')).toHaveStyle({ top: 0, height: 852 });
    expect(screen.queryByTestId('adaptive-shell-panel')).toBeNull();
    expect(screen.queryByTestId('search-map')).toBeNull();
  });

  it('uses the side panel on a wide screen, next to a map with its credit', async () => {
    await setWindow(1280, 800);
    await render(<SearchScreen />);
    const panel = screen.getByTestId('adaptive-shell-panel');
    expect(panel).toContainElement(screen.getByTestId('search-input'));
    expect(panel).toHaveStyle({ width: 360 });
    const map = screen.getByTestId('adaptive-shell-map');
    expect(map).toContainElement(screen.getByTestId('search-map'));
    expect(map).toContainElement(screen.getByText(mapStrings.attribution));
    expect(map).toContainElement(screen.getByText(mapStrings.poweredBy));
  });
});
