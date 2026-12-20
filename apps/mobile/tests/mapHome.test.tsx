import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as Location from 'expo-location';
import { Dimensions, Linking } from 'react-native';

import Home from '../src/app/index';
import { mapStrings } from '../src/i18n/map';
import { reportStrings } from '../src/i18n/report';
import { MAP_STYLES } from '../src/map/styles';
import { useParking } from '../src/state/parking';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';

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
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
}));

const mockEaseTo = jest.fn();

type MockProps = {
  children?: import('react').ReactNode;
  testID?: string;
  id?: string;
  [key: string]: unknown;
};

// MapLibre is native-only: render its components as plain views that keep their props.
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const passthrough =
    (name: string) =>
    ({ children, ...props }: MockProps) =>
      React.createElement(
        View,
        { ...props, testID: props.testID ?? `${name}${props.id ? `-${props.id}` : ''}` },
        children,
      );
  const Camera = ({ ref, ...props }: MockProps & { ref?: import('react').Ref<unknown> }) => {
    React.useImperativeHandle(ref, () => ({
      easeTo: mockEaseTo,
      flyTo: mockEaseTo,
      jumpTo: mockEaseTo,
    }));
    return React.createElement(View, { ...props, testID: 'maplibre-camera' });
  };
  const MapView = passthrough('maplibre-map');
  const Map = ({ ref, ...props }: MockProps & { ref?: import('react').Ref<unknown> }) => {
    React.useImperativeHandle(ref, () => ({
      getViewState: async () => ({
        bounds: [-122.44, 37.76, -122.4, 37.79],
        zoom: 14,
        center: [-122.42, 37.775],
        bearing: 0,
        pitch: 0,
      }),
    }));
    return React.createElement(MapView, props);
  };
  return {
    Map,
    Camera,
    GeoJSONSource: passthrough('source'),
    Layer: passthrough('layer'),
    Images: () => null,
    NativeUserLocation: () => React.createElement(View, { testID: 'user-location' }),
  };
});

jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));

// Five cameras: three within a mile of the user, two further away.
jest.mock('../src/data/useCameraIndex', () => {
  const core = jest.requireActual<typeof import('@sightroute/core')>('@sightroute/core');
  const home = { lat: 37.7749, lon: -122.4194 };
  const at = (
    id: string,
    bearing: number,
    meters: number,
    type: 'alpr' | 'speed' | 'red_light',
  ) => {
    const p = core.destinationPoint(home, bearing, meters);
    return { id, lat: p.lat, lon: p.lon, type, directions: [bearing] };
  };
  const cameras = [
    at('osm-n101', 0, 200, 'alpr'),
    at('osm-n102', 90, 800, 'speed'),
    at('osm-n103', 200, 1500, 'red_light'),
    at('osm-n104', 300, 3000, 'alpr'),
    at('osm-n105', 45, 9000, 'alpr'),
  ];
  const state = {
    index: new core.CameraIndex(cameras),
    cameras,
    status: 'ready',
    source: 'bundled',
  };
  return { useCameraIndex: () => state };
});

const HOME = { latitude: 37.7749, longitude: -122.4194 };
const fix = { coords: { ...HOME, accuracy: 5 }, timestamp: 0 };
const mocked = Location as jest.Mocked<typeof Location>;

function permission(granted: boolean, canAskAgain = true) {
  return {
    granted,
    canAskAgain,
    status: granted ? 'granted' : 'denied',
    expires: 'never',
  } as Location.LocationPermissionResponse;
}

async function setWindow(width: number, height: number) {
  await act(async () => {
    Dimensions.set({
      window: { width, height, scale: 2, fontScale: 1 },
      screen: { width, height, scale: 2, fontScale: 1 },
    });
  });
}

/** Simulates MapLibre finishing its first load. */
async function loadMap() {
  await act(async () => {
    fireEvent(screen.getByTestId('map-view'), 'didFinishLoadingMap', { nativeEvent: null });
  });
}

/** Simulates MapLibre reporting the visible region. */
async function moveMap(bounds: [number, number, number, number], zoom: number) {
  await act(async () => {
    fireEvent(screen.getByTestId('map-view'), 'regionDidChange', {
      nativeEvent: { bounds, zoom, center: [0, 0], bearing: 0, pitch: 0 },
    });
  });
}

describe('map home', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
    useTrip.setState({ driving: false });
    jest.clearAllMocks();
    mocked.getForegroundPermissionsAsync.mockResolvedValue(permission(true));
    mocked.requestForegroundPermissionsAsync.mockResolvedValue(permission(true));
    mocked.getLastKnownPositionAsync.mockResolvedValue(fix as Location.LocationObject);
    mocked.watchPositionAsync.mockResolvedValue({ remove: jest.fn() });
    await setWindow(393, 852);
  });

  it('renders the map with search, controls and OSM attribution', async () => {
    await render(<Home />);

    expect(screen.getByTestId('map-view')).toBeOnTheScreen();
    expect(screen.getByRole('search', { name: mapStrings.searchLabel })).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.searchPlaceholder)).toBeOnTheScreen();
    for (const name of [
      mapStrings.recenter,
      mapStrings.layers,
      mapStrings.drive,
      mapStrings.settings,
    ]) {
      expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    }
    expect(screen.getByRole('link', { name: mapStrings.attribution })).toBeOnTheScreen();
    expect(screen.getByText(/© OpenStreetMap contributors/)).toBeOnTheScreen();
  });

  it('swaps the map style when the phone switches between light and dark', async () => {
    useSettings.setState({ theme: 'light' });
    await render(<Home />);
    expect(screen.getByTestId('map-view').props.mapStyle).toBe(MAP_STYLES.light);

    await act(async () => useSettings.setState({ theme: 'dark' }));
    expect(screen.getByTestId('map-view').props.mapStyle).toBe(MAP_STYLES.dark);
    expect(screen.getByTestId('user-location')).toBeOnTheScreen();
  });

  it('follows the user and shows how many cameras are within a mile', async () => {
    await render(<Home />);
    expect(await screen.findByTestId('user-location')).toBeOnTheScreen();
    expect(mockEaseTo).not.toHaveBeenCalled();
    await loadMap();

    expect(await screen.findByLabelText('3 cameras within 1 mile')).toBeOnTheScreen();
    expect(screen.getByTestId('user-location')).toBeOnTheScreen();
    expect(mockEaseTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [HOME.longitude, HOME.latitude], zoom: 14 }),
    );
    expect(screen.getByTestId('maplibre-camera').props.trackUserLocation).toBe('default');
    expect(screen.queryByTestId('location-banner')).toBeNull();
  });

  it('counts only the camera types shown on the map', async () => {
    useSettings.getState().set({ mapCameraTypes: ['speed'] });
    await render(<Home />);
    expect(await screen.findByLabelText('1 camera within 1 mile')).toBeOnTheScreen();
  });

  it('keeps showing a camera type whose alerts are off', async () => {
    useSettings.getState().set({ alertTypes: ['speed'] });
    await render(<Home />);
    expect(await screen.findByLabelText('3 cameras within 1 mile')).toBeOnTheScreen();
  });

  it('centers on the US and offers to turn on location when permission is denied', async () => {
    mocked.getForegroundPermissionsAsync.mockResolvedValue(permission(false));
    await render(<Home />);

    expect(await screen.findByTestId('location-banner')).toBeOnTheScreen();
    expect(screen.queryByTestId('nearby-badge')).toBeNull();
    expect(screen.queryByTestId('user-location')).toBeNull();
    expect(screen.getByTestId('maplibre-camera').props.initialViewState).toEqual(
      expect.objectContaining({ center: [-98.35, 39.5] }),
    );

    await fireEvent.press(screen.getByRole('button', { name: mapStrings.locationOff.action }));
    expect(mocked.requestForegroundPermissionsAsync).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('location-banner')).toBeNull());
  });

  it('starts Drive mode and opens search and settings', async () => {
    await render(<Home />);

    await fireEvent.press(screen.getByRole('button', { name: mapStrings.drive }));
    // The Drive screen sets `driving` while it runs (see tripFlow.test), not the button.
    expect(router.push).toHaveBeenCalledWith({ pathname: '/navigate', params: { mode: 'drive' } });

    await fireEvent.press(screen.getByRole('search', { name: mapStrings.searchLabel }));
    expect(router.push).toHaveBeenCalledWith('/search');
    await fireEvent.press(screen.getByRole('button', { name: mapStrings.settings }));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  it('feeds cameras in view to the clustered layer and opens a camera’s details on tap', async () => {
    await render(<Home />);
    await moveMap([-122.44, 37.76, -122.4, 37.79], 15);

    const source = screen.getByTestId('source-cameras-points');
    expect(source.props.cluster).toBe(true);
    const ids = (source.props.data as { features: Array<{ properties: { id?: string } }> }).features
      .map((f) => f.properties.id)
      .sort();
    expect(ids).toEqual(['osm-n101', 'osm-n102', 'osm-n103', 'osm-n104']);
    const wedges = screen.getByTestId('source-cameras-wedges').props.data as {
      features: unknown[];
    };
    expect(wedges.features).toHaveLength(4);

    const stopPropagation = jest.fn();
    await act(async () => {
      fireEvent(source, 'press', {
        stopPropagation,
        nativeEvent: {
          features: [
            {
              type: 'Feature',
              properties: { id: 'osm-n102' },
              geometry: { type: 'Point', coordinates: [0, 0] },
            },
          ],
        },
      });
    });

    expect(screen.getByTestId('camera-detail')).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.cameraType.speed)).toBeOnTheScreen();
    expect(screen.getByText('East')).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.detail.sourceValue)).toBeOnTheScreen();

    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(screen.getByRole('button', { name: mapStrings.detail.report }));
    expect(openURL).toHaveBeenCalledWith('https://www.openstreetmap.org/edit?node=102');

    await fireEvent.press(screen.getByRole('button', { name: mapStrings.detail.close }));
    expect(screen.queryByTestId('camera-detail')).toBeNull();
  });

  it('zooms into a cluster when it is tapped', async () => {
    await render(<Home />);
    await moveMap([-122.44, 37.76, -122.4, 37.79], 11);
    mockEaseTo.mockClear();
    // Wedges only show zoomed in, so none are built here.
    const wedges = screen.getByTestId('source-cameras-wedges').props.data as {
      features: unknown[];
    };
    expect(wedges.features).toHaveLength(0);

    await act(async () => {
      fireEvent(screen.getByTestId('source-cameras-points'), 'press', {
        stopPropagation: jest.fn(),
        nativeEvent: {
          features: [
            {
              type: 'Feature',
              properties: { point_count: 3, n: 3 },
              geometry: { type: 'Point', coordinates: [-122.42, 37.77] },
            },
          ],
        },
      });
    });
    expect(mockEaseTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [-122.42, 37.77], zoom: 13 }),
    );
  });

  it('shows layer toggles for the map only, leaving alerts on', async () => {
    await render(<Home />);
    await fireEvent.press(screen.getByRole('button', { name: mapStrings.layers }));

    expect(screen.getByTestId('layers-panel')).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.layersSheet.camerasNote)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('switch', { name: 'Speed cameras' }));
    expect(useSettings.getState().mapCameraTypes).toEqual(['alpr', 'red_light']);
    expect(useSettings.getState().alertTypes).toEqual(['alpr', 'speed', 'red_light']);
    expect(await screen.findByLabelText('2 cameras within 1 mile')).toBeOnTheScreen();
    await fireEvent.press(
      screen.getByRole('radio', { name: `${mapStrings.layersSheet.theme}: Dark` }),
    );
    expect(useSettings.getState().theme).toBe('dark');
  });

  it('offers a camera density heat map in Map layers, off by default', async () => {
    await render(<Home />);
    await fireEvent.press(screen.getByRole('button', { name: mapStrings.layers }));
    const toggle = screen.getByRole('switch', { name: mapStrings.layersSheet.heatmap });
    expect(toggle).not.toBeChecked();
    expect(useSettings.getState().mapHeatmap).toBe(false);
    await fireEvent.press(toggle);
    expect(useSettings.getState().mapHeatmap).toBe(true);
  });

  it('draws the heat map from the shown cameras, weighted, only while it is on', async () => {
    await render(<Home />);
    await moveMap([-125, 24, -66, 50], 4);
    // Always mounted, so it keeps its place under the pins; hidden while off.
    expect(screen.getByTestId('layer-cameras-heat').props.layout).toEqual({ visibility: 'none' });
    expect(
      (screen.getByTestId('source-cameras-heat').props.data as { features: unknown[] }).features,
    ).toEqual([]);

    await act(async () =>
      useSettings.getState().set({ mapHeatmap: true, mapCameraTypes: ['alpr'] }),
    );
    expect(screen.getByTestId('layer-cameras-heat').props.layout).toEqual({
      visibility: 'visible',
    });
    const heat = screen.getByTestId('source-cameras-heat').props.data as {
      features: Array<{ properties: { n: number } }>;
    };
    // The three plate readers among the five test cameras.
    expect(heat.features.reduce((sum, f) => sum + f.properties.n, 0)).toBe(3);
    // The pins fade in as the heat map fades out.
    expect(screen.getByTestId('layer-cameras-camera').props.paint['circle-opacity'][2]).toEqual([
      'zoom',
    ]);
  });

  it('pins a camera report at the middle of the map, never at the user’s own location', async () => {
    useParking.getState().clear();
    await render(<Home />);
    expect(await screen.findByTestId('user-location')).toBeOnTheScreen();
    await loadMap();
    // The user pans across town to a camera; their phone is still at HOME.
    await moveMap([-122.3, 37.8, -122.26, 37.84], 14);

    await fireEvent.press(screen.getByRole('button', { name: reportStrings.spot.pinButton }));
    const pin = screen.getByTestId('source-spot-pin');
    const [lon, lat] = (pin.props.data as GeoJSON.FeatureCollection<GeoJSON.Point>).features[0]!
      .geometry.coordinates as [number, number];
    expect(lon).toBeCloseTo(-122.28, 6);
    expect(lat).toBeCloseTo(37.82, 6);
    expect(screen.getByText(reportStrings.spot.whereSplit)).toBeOnTheScreen();
    // The map moves the pin into the part of the screen above the sheet.
    const reveal = mockEaseTo.mock.calls.at(-1)![0] as {
      center: [number, number];
      padding: { bottom: number };
    };
    expect(reveal.center[0]).toBeCloseTo(-122.28, 6);
    expect(reveal.center[1]).toBeCloseTo(37.82, 6);
    expect(reveal.padding.bottom).toBeGreaterThan(852 / 2);

    // "I parked here" from the button still means where the phone is.
    await fireEvent.press(screen.getByTestId('spot-parked'));
    await fireEvent.press(screen.getByTestId('parking-save'));
    expect(useParking.getState().spot).toMatchObject({ lat: HOME.latitude, lon: HOME.longitude });
    expect(screen.queryByTestId('source-spot-pin')).toBeNull();
    expect(mockEaseTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ padding: { bottom: 0 } }),
    );
  });

  it('uses the held point for both a report and parking after a long press', async () => {
    useParking.getState().clear();
    await render(<Home />);
    await loadMap();
    await act(async () => {
      fireEvent(screen.getByTestId('map-view'), 'longPress', {
        nativeEvent: { lngLat: [-122.5, 37.7] },
      });
    });
    const pin = screen.getByTestId('source-spot-pin');
    expect(
      (pin.props.data as GeoJSON.FeatureCollection<GeoJSON.Point>).features[0]!.geometry
        .coordinates,
    ).toEqual([-122.5, 37.7]);
    expect(screen.getByText(reportStrings.spot.wherePin)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('spot-parked'));
    await fireEvent.press(screen.getByTestId('parking-save'));
    expect(useParking.getState().spot).toMatchObject({ lat: 37.7, lon: -122.5 });
  });

  it('shows a nearby list and quick actions in a side panel on wide screens', async () => {
    await setWindow(1000, 800);
    await render(<Home />);

    expect(await screen.findByTestId('nearby-panel')).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.panel.title.toUpperCase())).toBeOnTheScreen();
    expect(
      await screen.findByRole('button', {
        name: 'License plate reader, 0.1 mi away, facing north',
      }),
    ).toBeOnTheScreen();
    // Search and Drive move into the panel, so each appears once.
    expect(screen.getAllByRole('search', { name: mapStrings.searchLabel })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: mapStrings.drive })).toHaveLength(1);
    expect(screen.getByRole('link', { name: mapStrings.attribution })).toBeOnTheScreen();
  });
});
