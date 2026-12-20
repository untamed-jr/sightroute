import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Place } from '@sightroute/core';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import NavigateScreen from '../src/app/navigate';
import { mapStrings } from '../src/i18n/map';
import { drivingStrings } from '../src/i18n/driving';
import { navStrings } from '../src/i18n/nav';
import { useParking } from '../src/state/parking';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';
import { colors, radius } from '../src/theme/tokens';
import { eastRoute, eastRouteWithStops, fixAt, planOf, pointAt } from './navFixtures';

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
// Keep camera data in its loading state: the real loader would read the bundled snapshot and
// fetch the manifest.
jest.mock('../src/data/useCameraIndex', () => ({
  useCameraIndex: () => ({ index: null, cameras: [], status: 'loading' }),
  getCameraIndex: () => null,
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
const { router } = require('expo-router') as { router: Record<string, jest.Mock> };
const KeepAwake = require('expo-keep-awake') as Record<string, jest.Mock>;
const Location = require('expo-location') as Record<string, jest.Mock>;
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
  lon: 2000 / 111_195,
};

describe('navigate screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    mockLocation.permission = { granted: true, canAskAgain: true };
    delete mockParams.mode;
    useSettings.getState().resetAll();
    const trip = useTrip.getState();
    trip.setDriving(false);
    trip.clear();
  });

  it.each(['light', 'dark'] as const)(
    '%s: the turn banner uses the banner colors',
    async (scheme) => {
      useSettings.setState({ theme: scheme });
      const trip = useTrip.getState();
      trip.setDestination(destination);
      trip.setPlanned(planOf(eastRoute()), true);

      await render(<NavigateScreen />);
      await settle();
      await deliver(fixAt(1000));
      expect(screen.getByTestId('maneuver-banner')).toHaveStyle({
        backgroundColor: colors[scheme].banner,
        borderRadius: radius.md,
      });
      expect(screen.getByTestId('maneuver-distance')).toHaveStyle({
        color: colors[scheme].bannerText,
      });
      expect(screen.getByTestId('maneuver-title')).toHaveStyle({
        color: colors[scheme].bannerText,
      });
    },
  );

  it('route mode: banner, trip bar, and End stops everything after confirmation', async () => {
    const trip = useTrip.getState();
    trip.setDestination(destination);
    trip.setPlanned(planOf(eastRoute()), true);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

    await render(<NavigateScreen />);
    await settle();
    expect(screen.getByTestId('maneuver-banner')).toBeOnTheScreen();
    expect(sounds.prepareAlertAudio).toHaveBeenCalledTimes(1);
    expect(KeepAwake.activateKeepAwakeAsync).toHaveBeenCalledTimes(1);

    await deliver(fixAt(1000));
    expect(screen.getByTestId('maneuver-distance')).toHaveTextContent('0.6 mi');
    expect(screen.getByTestId('trip-distance-left')).toHaveTextContent('0.6 mi');
    expect(screen.getByTestId('trip-time-left')).toHaveTextContent('2 min');
    expect(screen.getByText(mapStrings.attribution)).toBeOnTheScreen();
    expect(screen.getByText(mapStrings.poweredBy)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: navStrings.tripBar.endTripLabel }));
    expect(alert).toHaveBeenCalledTimes(1);
    // Nothing stops until the driver confirms.
    expect(mockLocation.started).toBe(true);
    const buttons = alert.mock.calls[0]![2] as AlertButton[];
    await act(async () => buttons.find((b) => b.style === 'destructive')?.onPress?.());
    await settle();

    expect(mockLocation.started).toBe(false);
    expect(useTrip.getState().planned).toBeUndefined();
    expect(KeepAwake.deactivateKeepAwake).toHaveBeenCalled();
    // A short summary, then back to the map.
    expect(screen.getByTestId('trip-summary')).toBeOnTheScreen();
    expect(screen.getByText(drivingStrings.summary.endedTitle)).toBeOnTheScreen();
    expect(router.dismissTo).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: drivingStrings.summary.done }));
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('route mode: shows the arrived sheet and has already stopped tracking', async () => {
    const trip = useTrip.getState();
    trip.setDestination(destination);
    trip.setPlanned(planOf(eastRoute()), true);
    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1985));
    await settle();

    expect(screen.getByTestId('arrived-sheet')).toBeOnTheScreen();
    expect(screen.getByText(navStrings.arrived.title)).toBeOnTheScreen();
    expect(screen.getByText('Library')).toBeOnTheScreen();
    expect(screen.getByTestId('trip-summary-cameras')).toHaveTextContent(
      '0 plate readers were near the fastest route; you passed 0.',
    );
    expect(screen.getByTestId('parking-offer')).toBeOnTheScreen();
    expect(mockLocation.started).toBe(false);

    // The spot saved is where the car stopped, not the destination's own point.
    useParking.getState().clear();
    await fireEvent.press(screen.getByTestId('parking-offer-save'));
    const arrivedAt = fixAt(1985);
    expect(useParking.getState().spot).toMatchObject({ lat: arrivedAt.lat, lon: arrivedAt.lon });
    expect(useTrip.getState().destination).toBeUndefined();

    await fireEvent.press(screen.getByTestId('arrived-done'));
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('route mode with a stop: names it, titles its arrival, then notes it and moves on', async () => {
    const gas: Place = { id: 'gas', name: 'Corner Gas', label: 'Corner Gas', ...pointAt(1000) };
    const trip = useTrip.getState();
    trip.setDestination(destination);
    trip.addStop(gas);
    trip.setPlanned(planOf(eastRouteWithStops([1000])), true);

    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(900));
    expect(screen.getByTestId('trip-next-stop')).toHaveTextContent(
      navStrings.nextStop('Corner Gas'),
    );
    expect(screen.getByTestId('maneuver-title')).toHaveTextContent(
      navStrings.banner.arrivingAtStop('Corner Gas'),
    );

    await deliver(fixAt(995));
    await settle();
    expect(screen.getByTestId('trip-status')).toHaveTextContent(
      navStrings.status.stopReached('Corner Gas', 'Library'),
    );
    expect(screen.queryByTestId('trip-next-stop')).toBeNull();
    expect(screen.queryByTestId('arrived-sheet')).toBeNull();
    expect(mockLocation.started).toBe(true);
    expect(useTrip.getState().stops).toEqual([]);
  });

  it('route mode without a route explains and never starts location', async () => {
    await render(<NavigateScreen />);
    await settle();
    expect(screen.getByText(navStrings.errors.noRouteTitle)).toBeOnTheScreen();
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });

  it('shows a permission message when location is denied', async () => {
    mockLocation.permission = { granted: false, canAskAgain: false };
    mockParams.mode = 'drive';
    await render(<NavigateScreen />);
    await settle();
    expect(screen.getByText(navStrings.errors.permissionTitle)).toBeOnTheScreen();
    expect(Location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });

  it('Drive mode: speed readout, mute toggle, and unmount stops tracking', async () => {
    mockParams.mode = 'drive';
    const view = await render(<NavigateScreen />);
    await settle();
    expect(screen.getByTestId('drive-header')).toBeOnTheScreen();
    expect(screen.getByTestId('drive-speed')).toHaveTextContent('--');
    // Camera data is mocked as still loading in this test.
    expect(screen.getByText(navStrings.status.camerasLoading)).toBeOnTheScreen();

    await deliver(fixAt(100, 0, { speed: 13.4 }));
    expect(screen.getByTestId('drive-speed')).toHaveTextContent('30');

    await fireEvent.press(screen.getByRole('button', { name: navStrings.controls.mute }));
    expect(screen.getByRole('button', { name: navStrings.controls.unmute })).toBeOnTheScreen();

    expect(mockLocation.started).toBe(true);
    await view.unmount();
    await settle();
    expect(mockLocation.started).toBe(false);
    expect(useTrip.getState().driving).toBe(false);
    expect(sounds.releaseAlertAudio).toHaveBeenCalledTimes(1);
  });

  it('does not keep the screen awake when the setting is off', async () => {
    useSettings.getState().set({ keepAwake: false });
    mockParams.mode = 'drive';
    await render(<NavigateScreen />);
    await settle();
    expect(KeepAwake.activateKeepAwakeAsync).not.toHaveBeenCalled();
  });
});
