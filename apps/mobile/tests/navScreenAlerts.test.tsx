import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, type Camera, type Place } from '@sightroute/core';
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import NavigateScreen from '../src/app/navigate';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';
import { DEG_PER_METER, eastRoute, fixAt, planOf } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@maplibre/maplibre-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const stub = (name: string) => {
    const Stub = (props: { children?: React.ReactNode; testID?: string }) => (
      <View testID={props.testID ?? name}>{props.children}</View>
    );
    Stub.displayName = name;
    return Stub;
  };
  return {
    Map: stub('Map'),
    Camera: stub('Camera'),
    GeoJSONSource: stub('GeoJSONSource'),
    Layer: stub('Layer'),
    Images: () => null,
  };
});
const mockParams: { mode?: string } = {};
jest.mock('expo-router', () => ({
  router: {
    canDismiss: jest.fn(() => true),
    dismissTo: jest.fn(),
    replace: jest.fn(),
  },
  useLocalSearchParams: () => mockParams,
}));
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
// Camera data comes from the test, not the bundled snapshot or the network.
const mockCameraData: { index: CameraIndex | null } = { index: null };
jest.mock('../src/data/useCameraIndex', () => ({
  useCameraIndex: () => ({
    index: mockCameraData.index,
    cameras: [],
    status: mockCameraData.index ? 'ready' : 'loading',
  }),
  getCameraIndex: () => mockCameraData.index,
}));
// Off the route the session tries to reroute: no relay here, so it stays on the old route.
jest.mock('../src/api/relay', () => ({
  getRelayClient: () => {
    throw new Error('offline');
  },
}));
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));
const mockLocation = { started: false, permission: { granted: true, canAskAgain: true } };
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 },
  ActivityType: { AutomotiveNavigation: 2 },
  getForegroundPermissionsAsync: jest.fn(async () => mockLocation.permission),
  requestForegroundPermissionsAsync: jest.fn(async () => mockLocation.permission),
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

/* eslint-disable @typescript-eslint/no-require-imports */
const sounds = require('../src/alerts/sounds') as Record<string, jest.Mock>;
const TaskManager = require('expo-task-manager') as { defineTask: jest.Mock };
/* eslint-enable @typescript-eslint/no-require-imports */
type Executor = (body: { data: unknown; error: unknown }) => Promise<void>;
const taskExecutor = TaskManager.defineTask.mock.calls[0]![1] as Executor;

let stamp = 1;
async function deliver(fix: ReturnType<typeof fixAt>) {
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

const destination: Place = {
  id: 'p1',
  name: 'Library',
  label: 'Library, Main Street',
  lat: 0,
  lon: 2000 * DEG_PER_METER,
};

/** A camera `east` meters along the eastbound route and `north` meters off it. */
function at(id: string, east: number, north = 0, type: Camera['type'] = 'alpr'): Camera {
  return { id, lat: north * DEG_PER_METER, lon: east * DEG_PER_METER, type };
}

async function startTrip(cameras: Camera[], mode: 'route' | 'drive' = 'route') {
  mockCameraData.index = new CameraIndex(cameras);
  if (mode === 'drive') {
    mockParams.mode = 'drive';
  } else {
    const trip = useTrip.getState();
    trip.setDestination(destination);
    trip.setPlanned(planOf(eastRoute()), true);
  }
  await render(<NavigateScreen />);
  await settle();
}

const chimes = () => sounds.playAlertSound!.mock.calls.map((call) => call[0]);
const cardName = () => screen.queryByTestId('alert-name');

describe('navigate screen: camera alerts on a route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    mockLocation.permission = { granted: true, canAskAgain: true };
    delete mockParams.mode;
    mockCameraData.index = null;
    useSettings.getState().resetAll();
    const trip = useTrip.getState();
    trip.setDriving(false);
    trip.clear();
  });

  it('the fix that takes the driver off the route already alerts for a camera off the route', async () => {
    // A missed turn: the driver goes north at x = 400, toward a camera 400 m up that street.
    await startTrip([at('side-street', 400, 400)]);
    await deliver(fixAt(300));
    // One fix beyond the corridor is not "off route" yet (it takes two), so still filtered.
    await deliver(fixAt(400, 60, { heading: 0 }));
    expect(chimes()).toEqual([]);
    // The second one is: the filter is lifted for this very fix, 280 m from the camera.
    await deliver(fixAt(400, 120, { heading: 0 }));
    expect(chimes()).toEqual(['chime']);
    expect(cardName()).toBeOnTheScreen();
    expect(screen.getByTestId('alert-distance')).toHaveTextContent('0.2 mi');
  });

  it('back on the route, the filter is back with that fix', async () => {
    await startTrip([at('side-street', 400, 300)]);
    await deliver(fixAt(300));
    await deliver(fixAt(310, 60));
    await deliver(fixAt(320, 60));
    // Off the route and heading east: the camera is too far off to the side to be ahead.
    expect(chimes()).toEqual([]);
    // Back on the line, now pointing north at it, 300 m away: filtered again.
    await deliver(fixAt(420, 0, { heading: 0 }));
    expect(chimes()).toEqual([]);
    expect(cardName()).toBeNull();
  });

  it('the first fix of a route trip alerts only for cameras on the route', async () => {
    // Both ahead and in range from the start; `parallel` is 100 m off the route line.
    await startTrip([at('parallel', 300, 100, 'speed'), at('on-route', 400)]);
    await deliver(fixAt(0));
    expect(chimes()).toEqual(['chime']);
    expect(cardName()).toHaveTextContent('License plate camera ahead');
    await deliver(fixAt(50));
    expect(chimes()).toEqual(['chime']);
  });

  it('Drive mode has no route, so every camera ahead alerts', async () => {
    await startTrip([at('parallel', 300, 100, 'speed')], 'drive');
    await deliver(fixAt(0));
    expect(chimes()).toEqual(['chime']);
    expect(cardName()).toHaveTextContent('Speed camera ahead');
  });

  it('changing the alert distance or types during a trip does not repeat the alert on the card', async () => {
    await startTrip([at('on-route', 800)]);
    await deliver(fixAt(350));
    expect(chimes()).toEqual(['chime']);
    expect(cardName()).toBeOnTheScreen();

    await act(async () => useSettings.getState().set({ alertDistanceMeters: 800 }));
    expect(cardName()).toBeOnTheScreen();
    await deliver(fixAt(400));
    await act(async () => useSettings.getState().set({ alertTypes: ['alpr', 'speed'] }));
    await deliver(fixAt(450));
    expect(chimes()).toEqual(['chime']);
    expect(screen.getByTestId('alert-distance')).toHaveTextContent('0.2 mi');
  });

  it('a type turned on during a route trip alerts for its cameras on the route', async () => {
    useSettings.getState().set({ alertTypes: ['alpr'] });
    await startTrip([at('speed-on-route', 600, 0, 'speed')]);
    await deliver(fixAt(200));
    expect(chimes()).toEqual([]);
    await act(async () => useSettings.getState().set({ alertTypes: ['alpr', 'speed'] }));
    await deliver(fixAt(250));
    expect(chimes()).toEqual(['chime']);
    expect(cardName()).toHaveTextContent('Speed camera ahead');
  });
});

describe('navigate screen: extra-large guidance with an alert on a small phone', () => {
  const original = Dimensions.get('window');
  async function setWindow(width: number, height: number) {
    await act(async () => {
      Dimensions.set({
        window: { width, height, scale: 2, fontScale: 1 },
        screen: { width, height, scale: 2, fontScale: 1 },
      });
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    delete mockParams.mode;
    useSettings.getState().resetAll();
    const trip = useTrip.getState();
    trip.setDriving(false);
    trip.clear();
  });

  it('hides the speed readout while the alert shows, keeping some map', async () => {
    await setWindow(375, 667);
    try {
      useSettings.setState({ largeGuidance: true });
      await startTrip([at('far', 1500)]);
      await deliver(fixAt(0));
      expect(screen.getByTestId('speed-readout')).toBeOnTheScreen();
      await deliver(fixAt(1100));
      expect(cardName()).toBeOnTheScreen();
      expect(screen.getByTestId('alert-name').props.numberOfLines).toBe(1);
      expect(screen.queryByTestId('speed-readout')).toBeNull();

      // Normal text keeps both.
      await act(async () => useSettings.setState({ largeGuidance: false }));
      expect(screen.getByTestId('speed-readout')).toBeOnTheScreen();
    } finally {
      await setWindow(original.width, original.height);
    }
  });
});
