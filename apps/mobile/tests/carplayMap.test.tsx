import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { CarPlayLayout } from '../modules/carplay';
import { CarPlayRoot } from '../src/carplay/CarPlayRoot';
import { carSpeedSign, clearArea } from '../src/carplay/mapLayout';
import { useCarPlayUi } from '../src/carplay/uiStore';
import { mapStrings } from '../src/i18n/map';
import { useTripHub, type TripView } from '../src/nav/tripHub';
import type { Navigation } from '../src/nav/useNavigation';
import { useSettings } from '../src/state/settings';
import { colors } from '../src/theme/tokens';
import { contrast } from './colorHelpers';
import { eastRoute, fixAt, pointAt } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/** Layer ids in the order they were added: MapLibre draws them in this order. */
const mockLayers: string[] = [];
/** What each source was last given, by render or through its native handle. */
const mockData: Record<string, GeoJSON.FeatureCollection> = {};
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const Layer = ({ id, ...props }: { id: string; filter?: unknown; paint?: unknown }) => {
    React.useLayoutEffect(() => {
      mockLayers.push(id);
      return () => {
        mockLayers.splice(mockLayers.indexOf(id), 1);
      };
    }, [id]);
    return <View testID={id} {...props} />;
  };
  const GeoJSONSource = (props: {
    id: string;
    data: GeoJSON.FeatureCollection;
    ref?: React.Ref<object>;
    children?: React.ReactNode;
  }) => {
    const { id, data } = props;
    React.useLayoutEffect(() => {
      mockData[id] = data;
    }, [id, data]);
    React.useImperativeHandle(
      props.ref,
      () => ({
        getAnimatableRef: () => ({
          setNativeProps: (native: { data: string }) => {
            mockData[id] = JSON.parse(native.data) as GeoJSON.FeatureCollection;
          },
        }),
      }),
      [id],
    );
    return <>{props.children}</>;
  };
  return {
    Map: (props: { children?: React.ReactNode; testID?: string }) => (
      <View testID={props.testID}>{props.children}</View>
    ),
    Camera: () => null,
    Images: () => null,
    GeoJSONSource,
    Layer,
  };
});
jest.mock('../src/data/useCameraIndex', () => ({
  useCameraIndex: () => ({ index: null, cameras: [], status: 'loading' }),
  getCameraIndex: () => null,
}));
jest.mock('../src/alerts/sounds', () => ({
  playAlertSound: jest.fn(),
  prepareAlertAudio: jest.fn(async () => undefined),
  releaseAlertAudio: jest.fn(),
  SOUND_DURATION_MS: { chime: 700, soft: 350 },
}));
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6, High: 4 },
  ActivityType: { AutomotiveNavigation: 2 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getLastKnownPositionAsync: jest.fn(async () => ({
    coords: { latitude: 0, longitude: 0, heading: -1 },
    timestamp: 1,
  })),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
  hasStartedLocationUpdatesAsync: jest.fn(async () => false),
}));
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
}));

const inset = (top: number, right: number, bottom: number, left: number) => ({
  top,
  right,
  bottom,
  left,
});
/** Car displays, in points, during guidance: the panels on the left, the map buttons right. */
const SCREENS: Record<string, CarPlayLayout> = {
  'small 800x480': {
    size: { width: 400, height: 240 },
    safeArea: inset(44, 0, 0, 200),
    clearArea: inset(44, 44, 0, 200),
  },
  'standard 960x540': {
    size: { width: 480, height: 270 },
    safeArea: inset(44, 0, 0, 215),
    clearArea: inset(44, 48, 0, 215),
  },
  'wide 1920x720': {
    size: { width: 960, height: 360 },
    safeArea: inset(44, 0, 0, 330),
    clearArea: inset(44, 52, 0, 330),
  },
  'tall 900x1200': {
    size: { width: 300, height: 400 },
    safeArea: inset(150, 0, 60, 0),
    clearArea: inset(150, 48, 60, 0),
  },
  'driver on the right': {
    size: { width: 480, height: 270 },
    safeArea: inset(44, 215, 0, 0),
    clearArea: inset(44, 215, 0, 48),
  },
};

const route = eastRoute();
function tripAt(meters: number, speed: TripView['speed']): TripView {
  const nav: Navigation = {
    mode: 'route',
    status: 'active',
    route,
    fix: fixAt(meters),
    heading: 90,
    progress: {
      shapeIndex: 0,
      snapped: pointAt(meters),
      offsetMeters: 0,
      distanceAlongMeters: meters,
      remainingMeters: 2000 - meters,
      remainingSeconds: 100,
      maneuverIndex: 1,
      distanceToManeuverMeters: 2000 - meters,
    },
    weakSignal: false,
    rerouting: false,
    rerouteUnavailable: false,
    rerouteDegraded: false,
    offRoute: false,
    stopsReached: 0,
    stopsAhead: 0,
    stops: [],
    tripStops: [],
    end: jest.fn(),
  };
  return {
    host: 'phone',
    mode: 'route',
    nav,
    alert: null,
    muted: false,
    setMuted: jest.fn(),
    dismissAlert: jest.fn(),
    speed,
  };
}
const LIMIT = { limit: 35, speed: 31, over: false };
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));

describe('the CarPlay map', () => {
  beforeEach(() => {
    mockLayers.length = 0;
    useSettings.getState().resetAll();
    useTripHub.setState({ view: null, carTrip: null });
    useCarPlayUi.setState({
      connected: true,
      preview: null,
      following: true,
      scheme: 'dark',
      layout: SCREENS['wide 1920x720']!,
      locationAccess: 'granted',
    });
  });
  afterEach(() => useTripHub.setState({ view: null }));

  it('keeps the car above the route, stops and cameras when a trip starts', async () => {
    await render(<CarPlayRoot />);
    await settle();
    expect(mockLayers[mockLayers.length - 1]).toBe('carplay-puck-dot');
    await act(async () => useTripHub.setState({ view: tripAt(100, LIMIT) }));
    const car = mockLayers.indexOf('carplay-puck-halo');
    expect(car).toBeGreaterThan(-1);
    for (const under of [
      'carplay-line-far-line',
      'carplay-line-near-line',
      'carplay-stops-circle',
      'carplay-cameras-camera',
      'carplay-cameras-camera-glyph',
    ]) {
      expect(mockLayers.indexOf(under)).toBeGreaterThan(-1);
      expect(mockLayers.indexOf(under)).toBeLessThan(car);
    }
    // Also after the marker changes to a vehicle.
    await act(async () => useSettings.setState({ puckStyle: 'car' }));
    expect(mockLayers[mockLayers.length - 1]).toBe('carplay-puck-vehicle');
  });

  it('draws only the route ahead, from the car, and moves both between fixes', async () => {
    await render(<CarPlayRoot />);
    await act(async () => useTripHub.setState({ view: tripAt(1000, LIMIT) }));
    const car = () =>
      (mockData['carplay-puck']!.features[0]!.geometry as GeoJSON.Point).coordinates[0]!;
    const line = () =>
      (mockData['carplay-line-near']!.features[0]!.geometry as GeoJSON.LineString).coordinates;
    expect(car() * 111_195).toBeGreaterThan(999);
    expect(line()[0]![0]).toBeCloseTo(car(), 7);
    // Chunk 2 (800 to 1200 m) holds the car: whole ones are drawn from the next.
    expect(screen.getByTestId('carplay-line-far-line').props.filter).toEqual([
      '>=',
      ['get', 'i'],
      3,
    ]);
    const before = car();
    await act(async () => new Promise<void>((r) => setTimeout(r, 300)));
    expect((car() - before) * 111_195).toBeGreaterThan(1);
    expect(line()[0]![0]).toBeCloseTo(car(), 7);
  });

  it('shows the speed limit and speed during a trip, in the car’s look, over the credit', async () => {
    useSettings.setState({ theme: 'light' });
    await render(<CarPlayRoot />);
    expect(screen.queryByTestId('speed-readout')).toBeNull();
    await act(async () => useTripHub.setState({ view: tripAt(100, LIMIT) }));
    expect(screen.getByTestId('speed-limit-number')).toHaveTextContent('35');
    expect(screen.getByTestId('current-speed-number')).toHaveTextContent('31');
    expect(screen.getByTestId('current-speed')).toHaveStyle({
      backgroundColor: colors.dark.surface,
    });
    await act(async () => useCarPlayUi.setState({ scheme: 'light' }));
    expect(screen.getByTestId('current-speed')).toHaveStyle({
      backgroundColor: colors.light.surface,
    });

    await act(async () =>
      useTripHub.setState({ view: tripAt(110, { limit: 35, speed: 50, over: true }) }),
    );
    expect(screen.getByTestId('current-speed-over')).toBeOnTheScreen();
    // No known limit: no sign.
    await act(async () =>
      useTripHub.setState({ view: tripAt(120, { limit: null, speed: 31, over: false }) }),
    );
    expect(screen.queryByTestId('speed-limit-sign')).toBeNull();
    // Switched off in Settings: nothing.
    await act(async () =>
      useTripHub.setState({ view: tripAt(120, { limit: null, speed: null, over: false }) }),
    );
    expect(screen.queryByTestId('speed-readout')).toBeNull();
    await act(async () => useTripHub.setState({ view: null }));
    expect(screen.queryByTestId('speed-readout')).toBeNull();
  });

  it('keeps the whole credit clear of the map buttons', async () => {
    await render(<CarPlayRoot />);
    const credit = screen.getByTestId('carplay-map-credit');
    expect(credit).toHaveTextContent(mapStrings.attribution);
    // It wraps rather than being cut off.
    expect(credit.props.numberOfLines).toBeUndefined();
    const corner = StyleSheet.flatten(screen.getByTestId('carplay-corner').props.style);
    expect(corner).toMatchObject({ left: 336, right: 58, bottom: 6 });
  });
});

describe('the corner of the CarPlay map', () => {
  it('takes only the buttons’ side from CarPlay’s guide, never a lifted bottom edge', () => {
    const { size, safeArea } = SCREENS['wide 1920x720']!;
    expect(clearArea({ size, safeArea, clearArea: inset(44, 0, 220, 330) })).toEqual(
      inset(44, 56, 0, 330),
    );
    expect(clearArea(SCREENS['driver on the right']!)).toEqual(inset(44, 215, 0, 48));
  });

  it('assumes a column of buttons until CarPlay says where they are', () => {
    const { size, safeArea } = SCREENS['wide 1920x720']!;
    expect(clearArea({ size, safeArea }).right).toBe(56);
    expect(clearArea(null)).toMatchObject({ left: 0, bottom: 0 });
  });

  const credit = `${mapStrings.attribution} · ${mapStrings.poweredBy}`;
  it.each(Object.keys(SCREENS))('%s: the sign fits and never covers the car', (name) => {
    const layout = SCREENS[name]!;
    const sign = carSpeedSign(layout, credit)!;
    expect(sign).not.toBeNull();
    const clear = clearArea(layout);
    const width = layout.size.width - clear.left - clear.right;
    const height = layout.size.height - clear.top - clear.bottom;
    expect(sign.width).toBeLessThanOrEqual(width);
    expect(sign.height).toBeLessThanOrEqual(height);
    const carX = (layout.safeArea.left + layout.size.width - layout.safeArea.right) / 2;
    const carY = (layout.safeArea.top + layout.size.height - layout.safeArea.bottom) / 2;
    const right = clear.left + 6 + sign.width;
    const top = layout.size.height - clear.bottom - 24 - 12 - sign.height;
    expect(right <= carX - 20 || top >= carY + 20).toBe(true);
  });

  it('shows both numbers on ordinary screens, and full size on a wide one', () => {
    expect(carSpeedSign(SCREENS['small 800x480']!, credit)!.arrangement).not.toBe('limit-only');
    expect(carSpeedSign(SCREENS['wide 1920x720']!, credit)).toMatchObject({
      arrangement: 'row',
      sizes: { signNumber: { fontSize: 30 } },
    });
  });

  it('gives up on a map with no room', () => {
    const tiny = { size: { width: 200, height: 100 }, safeArea: inset(44, 0, 0, 120) };
    expect(carSpeedSign(tiny, credit)).toBeNull();
    expect(carSpeedSign(null, credit)).toBeNull();
  });
});

it.each(['light', 'dark'] as const)('%s: white reads on the guidance panel', (scheme) => {
  expect(contrast('#FFFFFF', colors[scheme].banner)).toBeGreaterThanOrEqual(4.5);
});
