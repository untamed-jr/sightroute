import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, type Camera, type CameraType } from '@sightroute/core';
import { act, render, screen } from '@testing-library/react-native';

import { AlertCard } from '../src/alerts/AlertCard';
import { CameraTypeBadge } from '../src/components/CameraTypeBadge';
import { RouteCard } from '../src/components/RouteCard';
import { CameraDetail } from '../src/map/CameraDetailSheet';
import { NearbyPanel } from '../src/map/NearbyPanel';
import { PIN_SHAPES } from '../src/map/pinShapes';
import { useSettings } from '../src/state/settings';
import { colors } from '../src/theme/tokens';
import { contrast } from './colorHelpers';
import { eastRoute } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@gorhom/bottom-sheet', () => ({
  __esModule: true,
  ...jest.requireActual<object>('@gorhom/bottom-sheet/mock'),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);

const TYPES: CameraType[] = ['alpr', 'speed', 'red_light'];
/** The badges are decorative, so hidden from screen readers. */
const HIDDEN = { includeHiddenElements: true };

describe('CameraTypeBadge', () => {
  beforeEach(() => {
    useSettings.setState({ theme: 'light', shapedCameraPins: false });
  });

  it.each(TYPES)('%s: a round badge while shape-coded pins are off', async (type) => {
    await render(<CameraTypeBadge type={type} size={34} iconSize={18} />);
    const badge = screen.getByTestId(`camera-badge-${type}`, HIDDEN);
    expect(badge.props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByTestId(/^camera-shape-/, HIDDEN)).toBeNull();
  });

  it.each(TYPES)('%s: its own shape while shape-coded pins are on', async (type) => {
    useSettings.setState({ shapedCameraPins: true });
    await render(<CameraTypeBadge type={type} size={34} iconSize={18} />);
    expect(screen.getByTestId(`camera-shape-${PIN_SHAPES[type].shape}`, HIDDEN)).toBeOnTheScreen();
  });

  it('follows the setting as it changes', async () => {
    await render(<CameraTypeBadge type="red_light" size={44} iconSize={24} />);
    expect(screen.queryByTestId('camera-shape-diamond', HIDDEN)).toBeNull();
    await act(async () => useSettings.setState({ shapedCameraPins: true }));
    expect(screen.getByTestId('camera-shape-diamond', HIDDEN)).toBeOnTheScreen();
  });

  it.each(['light', 'dark'] as const)(
    '%s: a shaped badge stands out on the screen and surface colors (3:1)',
    (scheme) => {
      const c = colors[scheme];
      for (const type of TYPES) {
        for (const bg of [c.background, c.surface]) {
          const edge = Math.max(contrast(c.camera[type], c.badgeRing), contrast(c.badgeRing, bg));
          expect({ type, bg, ok: edge >= 3 }).toEqual({ type, bg, ok: true });
        }
      }
    },
  );
});

describe('shapes wherever a camera type is shown', () => {
  beforeEach(() => {
    useSettings.setState({ theme: 'light', shapedCameraPins: true });
  });

  it('the camera details sheet', async () => {
    await render(
      <CameraDetail
        camera={{ id: 'osm-n1', lat: 1, lon: 2, type: 'red_light' }}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByTestId('camera-shape-diamond', HIDDEN)).toBeOnTheScreen();
  });

  it('the camera alert banner', async () => {
    const camera: Camera = { id: 'osm-n1', lat: 1, lon: 2, type: 'alpr' };
    await render(
      <AlertCard
        alert={{ camera, distanceMeters: 150 }}
        units="imperial"
        onDismiss={() => undefined}
      />,
    );
    expect(screen.getByTestId('camera-shape-roundedSquare', HIDDEN)).toBeOnTheScreen();
  });

  it('the nearby list', async () => {
    const index = new CameraIndex([
      { id: 'osm-n1', lat: 0, lon: 0.001, type: 'speed' },
      { id: 'osm-n2', lat: 0, lon: 0.002, type: 'red_light' },
    ]);
    await render(
      <NearbyPanel
        index={index}
        position={{ lat: 0, lon: 0 }}
        types={TYPES}
        units="imperial"
        onSelect={() => undefined}
        onSearch={() => undefined}
        onDrive={() => undefined}
        onLayers={() => undefined}
      />,
    );
    expect(screen.getByTestId('camera-shape-circle', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByTestId('camera-shape-diamond', HIDDEN)).toBeOnTheScreen();
  });

  it('the camera marks on a route card', async () => {
    const route = eastRoute();
    await render(
      <RouteCard
        route={route}
        plan={{
          mode: 'fastest',
          routes: [route],
          recommendedId: route.id,
          avoidedCount: 0,
          baselineCameraCount: 0,
          unavoidableCount: 0,
        }}
        cameras={{ count: 2, types: ['alpr', 'speed'], hits: [] }}
        units="imperial"
        roadAvoids={[]}
        selected
        onPress={() => undefined}
      />,
    );
    expect(screen.getByTestId('camera-shape-roundedSquare', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByTestId('camera-shape-circle', HIDDEN)).toBeOnTheScreen();
  });
});
