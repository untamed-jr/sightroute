import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, type Camera, type Place } from '@sightroute/core';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import NavigateScreen from '../src/app/navigate';
import { CarPlayRoot } from '../src/carplay/CarPlayRoot';
import { useCarPlayUi } from '../src/carplay/uiStore';
import { navStrings } from '../src/i18n/nav';
import { useTripHub } from '../src/nav/tripHub';
import { useCarTripScreen } from '../src/nav/useCarTripScreen';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';
import { eastRoute, fixAt, planOf } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
/** The latest props of each map part, by its id (or its name). */
const mockMapProps: Record<string, Record<string, unknown>> = {};
jest.mock('@maplibre/maplibre-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const { useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  const stub = (name: string) => {
    const Stub = (props: { children?: React.ReactNode; testID?: string; id?: string }) => {
      mockMapProps[props.id ?? name] = props;
      return <View testID={props.testID ?? name}>{props.children}</View>;
    };
    Stub.displayName = name;
    return Stub;
  };
  return {
    Map: stub('Map'),
    Camera: Object.assign(
      (props: { ref?: React.Ref<object> }) => {
        mockMapProps.Camera = props;
        useImperativeHandle(props.ref, () => ({
          // `useLiveMap` moves the camera through its ref, between renders.
          setStop: async (stop: Record<string, unknown>) => {
            mockMapProps.liveCamera = stop;
          },
        }));
        return null;
      },
      { displayName: 'Camera' },
    ),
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
    push: jest.fn(),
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
// Keep camera data in its loading state: the real loader would read the bundled snapshot and
// fetch the manifest.
const mockCameras: { index: CameraIndex | null } = { index: null };
jest.mock('../src/data/useCameraIndex', () => ({
  useCameraIndex: () => ({ index: mockCameras.index, cameras: [], status: 'loading' }),
  getCameraIndex: () => mockCameras.index,
}));
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));
const mockLocation = { started: false, permission: { granted: true, canAskAgain: true } };
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6, High: 4 },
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
  getLastKnownPositionAsync: jest.fn(async () => null),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { router } = require('expo-router') as { router: Record<string, jest.Mock> };
const Speech = require('expo-speech') as { speak: jest.Mock };
const Location = require('expo-location') as Record<string, jest.Mock>;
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
  lon: 2000 / 111_195,
};

function planTrip() {
  const trip = useTrip.getState();
  trip.setDestination(destination);
  trip.setPlanned(planOf(eastRoute()), true);
}

describe('a trip started in the car', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    mockLocation.permission = { granted: true, canAskAgain: true };
    mockCameras.index = null;
    delete mockParams.mode;
    useSettings.getState().resetAll();
    const trip = useTrip.getState();
    trip.setDriving(false);
    trip.clear();
    useTripHub.setState({ view: null, carTrip: null });
    useCarPlayUi.setState({ connected: true, preview: null, following: true });
  });

  it('is hosted by the CarPlay surface with no phone screen mounted', async () => {
    planTrip();
    await render(<CarPlayRoot />);
    expect(screen.getByTestId('carplay-map')).toBeOnTheScreen();
    expect(useTripHub.getState().view).toBeNull();
    expect(mockLocation.started).toBe(false);

    await act(async () => useTripHub.getState().startCarTrip());
    await settle();
    expect(mockLocation.started).toBe(true);
    expect(useTripHub.getState().view).toMatchObject({ host: 'carplay', mode: 'route' });

    await deliver(fixAt(1000));
    const view = useTripHub.getState().view!;
    expect(view.nav.status).toBe('active');
    expect(Math.round(view.nav.progress!.remainingMeters)).toBe(1000);

    // Ending the car's trip stops location; letting go of the host withdraws the trip.
    await act(async () => view.nav.end());
    await settle();
    expect(mockLocation.started).toBe(false);
    expect(useTripHub.getState().view?.nav.status).toBe('ended');
    await act(async () => useTripHub.getState().endCarTrip());
    expect(useTripHub.getState().view).toBeNull();
  });

  it('draws only a map and its credit on the car’s display', async () => {
    await render(<CarPlayRoot />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByTestId('carplay-map-credit')).toHaveTextContent(/OpenStreetMap/);
    expect(screen.queryByTestId('maneuver-banner')).toBeNull();
  });

  it('shows on the phone too, and End on the phone ends it for both', async () => {
    planTrip();
    const car = await render(<CarPlayRoot />);
    await act(async () => useTripHub.getState().startCarTrip());
    await settle();

    mockParams.mode = 'carplay';
    await render(<NavigateScreen />);
    await deliver(fixAt(1000));
    expect(screen.getByTestId('maneuver-banner')).toBeOnTheScreen();
    expect(screen.getByTestId('trip-distance-left')).toHaveTextContent('0.6 mi');
    // One trip, one location stream: the phone did not start its own.
    expect(useTripHub.getState().view?.host).toBe('carplay');

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await fireEvent.press(screen.getByRole('button', { name: navStrings.tripBar.endTripLabel }));
    const buttons = alert.mock.calls[0]![2] as AlertButton[];
    await act(async () => buttons.find((b) => b.style === 'destructive')?.onPress?.());
    await settle();
    expect(mockLocation.started).toBe(false);
    expect(useTripHub.getState().view?.nav.status).toBe('ended');
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    car.unmount();
  });

  it('leaves the phone’s trip screen when the car’s trip is over', async () => {
    planTrip();
    await render(<CarPlayRoot />);
    await act(async () => useTripHub.getState().startCarTrip());
    await settle();
    mockParams.mode = 'carplay';
    await render(<NavigateScreen />);
    expect(router.dismissTo).not.toHaveBeenCalled();
    await act(async () => useTripHub.getState().endCarTrip());
    await settle();
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(mockLocation.started).toBe(false);
  });

  it('a trip started on the phone takes over from the car’s', async () => {
    planTrip();
    await render(<CarPlayRoot />);
    await act(async () => useTripHub.getState().startCarTrip());
    await settle();

    await render(<NavigateScreen />);
    await settle();
    expect(useTripHub.getState().carTrip).toBeNull();
    expect(useTripHub.getState().view?.host).toBe('phone');
    expect(mockLocation.started).toBe(true);
    await deliver(fixAt(500));
    expect(useTripHub.getState().view?.nav.status).toBe('active');
  });

  it('starts while the phone still shows the last trip’s arrival', async () => {
    planTrip();
    await render(<CarPlayRoot />);
    const phone = await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1985));
    await settle();
    expect(useTripHub.getState().view).toMatchObject({ host: 'phone' });
    expect(useTripHub.getState().view?.nav.status).toBe('arrived');
    expect(mockLocation.started).toBe(false);

    planTrip();
    await act(async () => useTripHub.getState().startCarTrip());
    await settle();
    expect(useTripHub.getState().view).toMatchObject({ host: 'carplay' });
    expect(useTripHub.getState().view?.nav.status).toBe('active');
    expect(mockLocation.started).toBe(true);

    // The phone's old screen going away takes nothing from the car's trip.
    await phone.unmount();
    await settle();
    expect(useTripHub.getState().view).toMatchObject({ host: 'carplay' });
    expect(mockLocation.started).toBe(true);
    await deliver(fixAt(500));
    expect(useTripHub.getState().view?.nav.status).toBe('active');
  });

  it('starts while the phone still shows the summary of a trip ended there', async () => {
    planTrip();
    await render(<CarPlayRoot />);
    const phone = await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000));
    await act(async () => useTripHub.getState().view!.nav.end());
    await settle();
    expect(screen.getByTestId('trip-summary')).toBeOnTheScreen();
    expect(mockLocation.started).toBe(false);

    planTrip();
    await act(async () => useTripHub.getState().startCarTrip());
    await settle();
    expect(useTripHub.getState().view).toMatchObject({ host: 'carplay' });
    expect(useTripHub.getState().view?.nav.status).toBe('active');

    // Done on the old summary, and the screen going away, take nothing from the car's trip.
    await fireEvent.press(screen.getByTestId('trip-summary-done'));
    await phone.unmount();
    await settle();
    expect(useTripHub.getState().view).toMatchObject({ host: 'carplay' });
    expect(mockLocation.started).toBe(true);
    await deliver(fixAt(500));
    expect(useTripHub.getState().view?.nav.status).toBe('active');
  });

  it('opens the phone’s trip screen when the car starts a trip', async () => {
    await renderHook(() => useCarTripScreen());
    expect(router.push).not.toHaveBeenCalled();
    await act(async () => useTripHub.getState().startCarTrip());
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/navigate',
      params: { mode: 'carplay' },
    });
  });
});

describe('before setup on the phone', () => {
  const camera: Camera = { id: 'cam-1', type: 'alpr', lat: 0, lon: 1300 / 111_195 };

  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    mockLocation.permission = { granted: true, canAskAgain: true };
    mockCameras.index = new CameraIndex([camera]);
    useSettings.getState().resetAll();
    useTrip.getState().clear();
    useTripHub.setState({ view: null, carTrip: null });
    useCarPlayUi.getState().recenter();
    useCarPlayUi.setState({ connected: true, preview: null, locationAccess: null });
  });

  it('guides aloud and warns about cameras, with no phone screen and setup left undone', async () => {
    expect(useSettings.getState().onboarded).toBe(false);
    planTrip();
    await render(<CarPlayRoot />);
    await act(async () => useTripHub.getState().startCarTrip());
    await settle();
    await deliver(fixAt(0));
    expect(Speech.speak).toHaveBeenCalledWith(
      expect.stringContaining('First Street'),
      expect.anything(),
    );
    // The first instruction has been said; the queue speaks one line at a time.
    await act(async () => (Speech.speak.mock.calls[0]![1] as { onDone(): void }).onDone());
    await deliver(fixAt(1000));
    await deliver(fixAt(1010));
    expect(useTripHub.getState().view?.alert?.camera.id).toBe('cam-1');
    // The spoken line waits for the chime (0.7 s) to finish.
    await act(async () => new Promise<void>((r) => setTimeout(r, 900)));
    expect(Speech.speak).toHaveBeenCalledWith(
      expect.stringMatching(/license plate/i),
      expect.anything(),
    );
    expect(useSettings.getState().onboarded).toBe(false);
  });

  it('without location, shows the country and the cameras in view, or the place picked', async () => {
    mockLocation.permission = { granted: false, canAskAgain: true };
    await render(<CarPlayRoot />);
    await settle();
    expect(Location.watchPositionAsync).not.toHaveBeenCalled();
    expect(mockMapProps.Camera).toMatchObject({ zoom: 3 });
    await act(async () => useCarPlayUi.getState().zoomBy(1));
    expect(mockMapProps.Camera).toMatchObject({ zoom: 4 });

    const show = (zoom: number) =>
      act(async () =>
        (mockMapProps['Map'] as { onRegionDidChange(e: object): void }).onRegionDidChange({
          nativeEvent: { center: [0, 0], zoom, bounds: [-0.1, -0.1, 0.1, 0.1] },
        }),
      );
    const drawn = () =>
      (mockMapProps['carplay-cameras-points'] as { data: { features: unknown[] } }).data.features;
    expect(drawn()).toHaveLength(0);
    await show(12);
    expect(drawn()).toHaveLength(1);
    await show(4);
    expect(drawn()).toHaveLength(1);

    await act(async () => useCarPlayUi.setState({ place: { lat: 0, lon: 0.01 } }));
    expect(mockMapProps.Camera).toMatchObject({ center: [0.01, 0], zoom: 14.5 });
  });

  it('starts following when location is granted later', async () => {
    mockLocation.permission = { granted: false, canAskAgain: true };
    await render(<CarPlayRoot />);
    await settle();
    mockLocation.permission = { granted: true, canAskAgain: true };
    Location.getLastKnownPositionAsync!.mockImplementationOnce(async () => ({
      coords: { latitude: 0, longitude: 0.02, heading: -1 },
    }));
    await act(async () => useCarPlayUi.setState({ locationAccess: 'granted' }));
    await settle();
    expect(Location.watchPositionAsync).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(mockMapProps.liveCamera).toMatchObject({ center: [0.02, 0], zoom: 14.5, bearing: 0 }),
    );
  });
});

describe('a trip started on the phone', () => {
  it('is published for the car, and withdrawn when the screen goes', async () => {
    useTripHub.setState({ view: null, carTrip: null });
    delete mockParams.mode;
    planTrip();
    const phone = await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000));
    const view = useTripHub.getState().view!;
    expect(view).toMatchObject({ host: 'phone', mode: 'route', muted: false });
    expect(view.nav.route?.id).toBe('east');

    await act(async () => view.setMuted(true));
    expect(useTripHub.getState().view?.muted).toBe(true);
    expect(screen.getByRole('button', { name: navStrings.controls.unmute })).toBeOnTheScreen();

    // End from the car: the same call the phone's End makes.
    await act(async () => useTripHub.getState().view!.nav.end());
    await settle();
    expect(mockLocation.started).toBe(false);
    // The phone ran the trip, so it shows the trip summary, then leaves.
    expect(screen.getByTestId('trip-summary')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('trip-summary-done'));
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    await phone.unmount();
    expect(useTripHub.getState().view).toBeNull();
  });
});
