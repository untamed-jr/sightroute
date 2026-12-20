import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Place } from '@sightroute/core';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { extractExpoPathFromURL } from 'expo-router/build/fork/extractPathFromURL';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useEffect } from 'react';
import { Alert, Text } from 'react-native';

import * as nativeIntent from '../src/app/+native-intent';
import DriveLinkScreen from '../src/app/drive';
import ShortcutScreen from '../src/app/shortcut/[action]';
import { shortcutsStrings } from '../src/i18n/shortcuts';
import { grantShortcut } from '../src/shortcuts/links';
import { usePlaces } from '../src/state/places';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';

/*
 * Links into the app through the real router and the real link screens. The screens they lead
 * to are stand-ins that show where the router ended up; the route preview stand-in keeps the
 * real one's habit of forgetting the trip when it closes.
 */

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

const HOME: Place = { id: 'h', name: 'Home', label: '1 Main St', lat: 37.7749, lon: -122.4194 };
const WORK: Place = { id: 'w', name: 'Office', label: '2 Market St', lat: 37.79, lon: -122.4 };

function Layout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

function RouteStandIn() {
  const params = useLocalSearchParams<{ privacy?: string }>();
  const destination = useTrip((s) => s.destination);
  const planOnTap = useTrip((s) => s.planOnTap);
  useEffect(() => () => useTrip.getState().clear(), []);
  return (
    <Text>{`route to ${destination?.name ?? 'nowhere'} privacy=${params.privacy ?? '-'} tap=${planOnTap}`}</Text>
  );
}

function NavigateStandIn() {
  const params = useLocalSearchParams<{ mode?: string }>();
  return <Text>{`navigate mode=${params.mode ?? 'route'}`}</Text>;
}

const routes = {
  _layout: Layout,
  index: () => <Text>map</Text>,
  search: () => <Text>search</Text>,
  route: RouteStandIn,
  navigate: NavigateStandIn,
  drive: DriveLinkScreen,
  'shortcut/[action]': ShortcutScreen,
};

describe('links into the app', () => {
  let alert: jest.SpiedFunction<typeof Alert.alert>;

  beforeEach(() => {
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    alert.mockClear();
    useSettings.getState().resetAll();
    useSettings.getState().set({ onboarded: true });
    usePlaces.getState().clearAll();
    useTrip.getState().clear();
    useTrip.getState().setDriving(false);
  });

  it('maps the links to the routes that handle them, as expo-router reads them', () => {
    expect(extractExpoPathFromURL([], 'sightroute://shortcut/privacy-home')).toBe(
      'shortcut/privacy-home',
    );
    expect(extractExpoPathFromURL([], 'sightroute://shortcut/cameras-nearby')).toBe(
      'shortcut/cameras-nearby',
    );
    expect(extractExpoPathFromURL([], 'sightroute://drive')).toBe('drive');
  });

  it('a link that starts the app opens the route preview to Home with Privacy route on', async () => {
    usePlaces.getState().setHome(HOME);
    await renderRouter(routes, { initialUrl: '/shortcut/privacy-home' });
    await waitFor(() => expect(screen).toHavePathname('/route'));
    // A link from outside the app: nothing is planned (or sent) until the driver taps.
    expect(screen.getByText('route to Home privacy=1 tap=true')).toBeOnTheScreen();
  });

  it('Siri’s hand-off opens the route preview and plans straight away', async () => {
    usePlaces.getState().setHome(HOME);
    await renderRouter(routes, { initialUrl: '/' });
    await act(async () => {
      // What watchShortcutLinks does with the link the App Intent left in memory.
      grantShortcut('privacy-home');
      router.navigate('/shortcut/privacy-home');
    });
    await waitFor(() => expect(screen).toHavePathname('/route'));
    expect(screen.getByText('route to Home privacy=1 tap=false')).toBeOnTheScreen();
  });

  it('a link that arrives on the map opens the preview to Work, and Back returns to the map', async () => {
    usePlaces.getState().setWork(WORK);
    await renderRouter(routes, { initialUrl: '/' });
    await act(async () => router.navigate('/shortcut/privacy-work'));
    await waitFor(() => expect(screen).toHavePathname('/route'));
    expect(screen.getByText('route to Office privacy=1 tap=true')).toBeOnTheScreen();
    await act(async () => router.back());
    expect(screen).toHavePathname('/');
    expect(useTrip.getState().destination).toBeUndefined();
  });

  it('a link that arrives over another route preview plans the new destination', async () => {
    usePlaces.getState().setHome(HOME);
    await renderRouter(routes, { initialUrl: '/' });
    await act(async () => {
      useTrip.getState().setDestination(WORK);
      router.push('/route');
    });
    expect(screen.getByText('route to Office privacy=- tap=false')).toBeOnTheScreen();

    await act(async () => router.navigate('/shortcut/privacy-home'));
    await waitFor(() =>
      expect(screen.getByText('route to Home privacy=1 tap=true')).toBeOnTheScreen(),
    );
    expect(useTrip.getState().destination).toEqual(HOME);
  });

  it('without a saved Home it opens search and says how to set one', async () => {
    await renderRouter(routes, { initialUrl: '/shortcut/privacy-home' });
    await waitFor(() => expect(screen).toHavePathname('/search'));
    expect(alert).toHaveBeenCalledWith(
      shortcutsStrings.homeNotSet.title,
      shortcutsStrings.homeNotSet.body,
      expect.anything(),
    );
  });

  it('sightroute://drive asks before starting Drive', async () => {
    await renderRouter(routes, { initialUrl: '/drive' });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(screen).toHavePathname('/drive');
    const [title, , buttons] = alert.mock.calls.at(-1)!;
    expect(title).toBe(shortcutsStrings.confirmDrive.title);
    const start = buttons!.find((b) => b.text === shortcutsStrings.confirmDrive.start)!;
    await act(async () => start.onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/navigate'));
    expect(screen.getByText('navigate mode=drive')).toBeOnTheScreen();
  });

  it('the cameras-nearby link lands on the map, from a cold start or from another screen', async () => {
    await renderRouter(routes, { initialUrl: '/shortcut/cameras-nearby' });
    await waitFor(() => expect(screen).toHavePathname('/'));
    await act(async () => router.push('/search'));
    await act(async () => router.navigate('/shortcut/cameras-nearby'));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(screen.getByText('map')).toBeOnTheScreen();
  });

  it('a route link during a trip returns to the trip and leaves its destination alone', async () => {
    usePlaces.getState().setHome(HOME);
    await renderRouter(routes, { initialUrl: '/' });
    await act(async () => {
      useTrip.getState().setDestination(WORK);
      useTrip.getState().setNavigating(true);
      router.push('/navigate');
    });
    await act(async () => router.navigate('/shortcut/privacy-home'));
    await waitFor(() => expect(screen).toHavePathname('/navigate'));
    expect(useTrip.getState().destination).toEqual(WORK);
    expect(alert.mock.calls.at(-1)?.[0]).toBe(shortcutsStrings.tripRunning.title);
  });

  it('an unknown action opens the map', async () => {
    await renderRouter(routes, { initialUrl: '/shortcut/whatever' });
    await waitFor(() => expect(screen).toHavePathname('/'));
  });
});

describe('links the system opens, through src/app/+native-intent.ts', () => {
  const withIntent = { ...routes, '+native-intent': nativeIntent } as typeof routes;
  let alert: jest.SpiedFunction<typeof Alert.alert>;

  beforeEach(() => {
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    alert.mockClear();
    useSettings.getState().resetAll();
    useSettings.getState().set({ onboarded: true });
    usePlaces.getState().clearAll();
    useTrip.getState().clear();
    useTrip.getState().setDriving(false);
  });

  it('sightroute://navigate?mode=drive opens the map, not Drive', async () => {
    await renderRouter(withIntent, { initialUrl: '/navigate?mode=drive' });
    await waitFor(() => expect(screen.getByText('map')).toBeOnTheScreen());
    expect(screen).toHavePathname('/');
  });

  it('sightroute://drive asks before starting Drive', async () => {
    await renderRouter(withIntent, { initialUrl: '/drive' });
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(alert.mock.calls.at(-1)?.[0]).toBe(shortcutsStrings.confirmDrive.title);
    expect(screen).not.toHavePathname('/navigate');
  });

  it('a route link lands on the preview with nothing planned yet', async () => {
    usePlaces.getState().setHome(HOME);
    await renderRouter(withIntent, { initialUrl: '/shortcut/privacy-home?plan=1' });
    await waitFor(() => expect(screen).toHavePathname('/route'));
    expect(screen.getByText('route to Home privacy=1 tap=true')).toBeOnTheScreen();
  });

  it('Siri’s hand-off, navigating inside the app, still starts Drive in one step', async () => {
    await renderRouter(withIntent, { initialUrl: '/' });
    await act(async () => {
      grantShortcut('drive');
      router.navigate('/shortcut/drive');
    });
    await waitFor(() => expect(screen).toHavePathname('/navigate'));
    expect(screen.getByText('navigate mode=drive')).toBeOnTheScreen();
    expect(alert).not.toHaveBeenCalled();
  });
});
