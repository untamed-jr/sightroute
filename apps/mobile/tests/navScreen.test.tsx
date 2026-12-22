import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Place } from '@sightroute/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Alert, Dimensions, Linking, type AlertButton } from 'react-native';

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
    expect(screen.getByTestId('trip-time-left')).toHaveTextContent(/^[12] min$/);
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
    // TalkBack can't reach the finished trip behind the sheet.
    expect(
      screen.getByTestId('trip-behind-sheet', { includeHiddenElements: true }).props,
    ).toMatchObject({
      importantForAccessibility: 'no-hide-descendants',
      accessibilityElementsHidden: true,
    });
    expect(screen.queryByTestId('trip-bar')).toBeNull();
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

describe('navigate screen with extra-large guidance text', () => {
  const original = Dimensions.get('window');
  async function setWindow(width: number, height: number, fontScale = 1) {
    await act(async () => {
      Dimensions.set({
        window: { width, height, scale: 2, fontScale },
        screen: { width, height, scale: 2, fontScale },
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
    trip.setDestination(destination);
    trip.setPlanned(planOf(eastRoute()), true);
  });
  afterEach(async () => {
    await setWindow(original.width, original.height, original.fontScale);
  });

  it('a small phone: much larger banner and trip bar, numbers stacked over End', async () => {
    await setWindow(375, 667);
    useSettings.setState({ largeGuidance: false });
    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000));
    expect(screen.getByTestId('maneuver-distance')).toHaveStyle({ fontSize: 34 });
    expect(screen.getByTestId('trip-eta')).toHaveStyle({ fontSize: 26 });
    expect(screen.getByTestId('trip-bar')).toHaveStyle({ flexDirection: 'row' });

    await act(async () => useSettings.setState({ largeGuidance: true }));
    const distance = screen.getByTestId('maneuver-distance');
    expect(distance).toHaveStyle({ fontSize: 50, lineHeight: 56 });
    // Still follows the system text size, up to what a small phone has room for.
    expect(distance.props.maxFontSizeMultiplier).toBeCloseTo(60 / 50, 5);
    expect(screen.getByTestId('maneuver-title')).toHaveStyle({ fontSize: 28 });
    expect(screen.getByTestId('trip-eta')).toHaveStyle({ fontSize: 38 });
    expect(screen.getByTestId('trip-time-left')).toHaveStyle({ fontSize: 28 });
    expect(screen.getByTestId('trip-bar')).toHaveStyle({ flexDirection: 'column' });
    expect(screen.getByTestId('trip-bar-stats')).toHaveStyle({ flexWrap: 'wrap' });
    expect(screen.getByRole('button', { name: navStrings.tripBar.endTripLabel })).toBeOnTheScreen();
  });

  it('a wide screen: the side panel keeps the large trip bar stacked', async () => {
    await setWindow(1000, 800);
    useSettings.setState({ largeGuidance: true });
    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000));
    expect(screen.getByTestId('trip-panel')).toBeOnTheScreen();
    expect(screen.getByTestId('trip-bar')).toHaveStyle({ flexDirection: 'column' });
    const distance = screen.getByTestId('maneuver-distance');
    expect(distance).toHaveStyle({ fontSize: 50 });
    // The roomier map pane allows more growth with the system text size.
    expect(distance.props.maxFontSizeMultiplier).toBeCloseTo(80 / 50, 5);
  });

  it('a large system text size alone stacks the trip bar', async () => {
    await setWindow(393, 852, 1.6);
    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000));
    expect(screen.getByTestId('maneuver-distance')).toHaveStyle({ fontSize: 34 });
    expect(screen.getByTestId('trip-bar')).toHaveStyle({ flexDirection: 'column' });
  });
});

describe('navigate screen: the speed limit sign and the map credits', () => {
  const original = Dimensions.get('window');
  const setWindow = (width: number, height: number, fontScale = 1) =>
    act(async () => {
      const d = { width, height, scale: 2, fontScale };
      Dimensions.set({ window: d, screen: d });
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.started = false;
    delete mockParams.mode;
    useSettings.getState().resetAll();
    const trip = useTrip.getState();
    trip.setDriving(false);
    trip.clear();
    trip.setDestination(destination);
    trip.setPlanned(planOf(eastRoute()), true);
  });
  afterEach(async () => {
    await act(async () => useSettings.getState().set({ language: 'system' }));
    await setWindow(original.width, original.height, original.fontScale);
  });

  // Jest has no layout engine. What it can prove: the sign and the credits are stacked in one
  // column, in normal flow, so no size of either can make them overlap.
  it.each([
    ['a small phone', 375, 667, 1, false, 'en'],
    ['a small phone, extra-large text', 375, 667, 1.35, true, 'es'],
    ['a large phone', 440, 956, 1, false, 'es'],
    ['a large phone, extra-large text', 440, 956, 1, true, 'en'],
    ['an unfolded foldable', 1000, 800, 1, false, 'en'],
  ] as const)('%s: stacks the sign over the credits', async (_, w, h, scale, large, language) => {
    await setWindow(w, h, scale);
    useSettings.setState({ largeGuidance: large, language, showSpeedLimit: true });
    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000, 0, { speed: 13.4 }));

    const column = screen.getByTestId('credits-column');
    const above = screen.getByTestId('above-credits');
    expect(within(above).getByTestId('speed-readout')).toBeOnTheScreen();
    expect(within(column).getByTestId('map-attribution')).toBeOnTheScreen();
    expect(within(column).getByTestId('routing-attribution')).toBeOnTheScreen();
    expect(within(above).queryByTestId('map-attribution')).toBeNull();
    // Neither leaves the column's flow.
    expect(above).not.toHaveStyle({ position: 'absolute' });
    expect(column).toHaveStyle({ position: 'absolute' });
    // The column ends before the buttons at the right (16 + 56, and 8 between).
    expect(column).toHaveStyle({ right: 80 });
    // The sign lets touches through to the map; the credits take theirs.
    expect(above.props.pointerEvents).toBe('none');
    expect(column.props.pointerEvents).toBe('box-none');
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(screen.getByTestId('map-attribution'));
    await fireEvent.press(screen.getByTestId('routing-attribution'));
    expect(openURL).toHaveBeenCalledTimes(2);
  });

  it('keeps the credits, with no gap for a sign, when the sign is off', async () => {
    useSettings.setState({ showSpeedLimit: false });
    await render(<NavigateScreen />);
    await settle();
    await deliver(fixAt(1000, 0, { speed: 13.4 }));
    expect(screen.queryByTestId('speed-readout')).toBeNull();
    expect(screen.queryByTestId('above-credits')).toBeNull();
    expect(screen.getByTestId('map-attribution')).toBeOnTheScreen();
  });

  it('credits openrouteservice on a route where there is room, never on a Drive', async () => {
    const ors = () => screen.queryByTestId('openrouteservice-attribution');
    await setWindow(402, 874);
    const view = await render(<NavigateScreen />);
    await settle();
    expect(ors()).toBeOnTheScreen();
    await setWindow(360, 560);
    expect(ors()).toBeNull();
    await view.unmount();

    await setWindow(402, 874);
    mockParams.mode = 'drive';
    await render(<NavigateScreen />);
    await settle();
    expect(ors()).toBeNull();
    expect(screen.getByTestId('routing-attribution')).toBeOnTheScreen();
  });
});
