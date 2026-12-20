import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Place } from '@sightroute/core';
import { act, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { shortcutsStrings } from '../src/i18n/shortcuts';
import { useRecenterRequests } from '../src/map/recenterRequests';
import { useTripHub } from '../src/nav/tripHub';
import { ShortcutRunner } from '../src/shortcuts/ShortcutRunner';
import { usePlaces } from '../src/state/places';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => {
  const router = {
    back: jest.fn(),
    canDismiss: jest.fn(() => true),
    canGoBack: jest.fn(() => true),
    dismissTo: jest.fn(),
    replace: jest.fn(),
  };
  return { router, useRouter: () => router };
});
// Stored places are read when the test says so, as on a cold start.
jest.mock('../src/state/places', () => {
  const actual = jest.requireActual<typeof import('../src/state/places')>('../src/state/places');
  const { create } = jest.requireActual<typeof import('zustand')>('zustand');
  const hydration = create<{ hydrated: boolean }>(() => ({ hydrated: true }));
  return {
    ...actual,
    usePlacesHydrated: () => hydration((s) => s.hydrated),
    mockSetHydrated: (hydrated: boolean) => hydration.setState({ hydrated }),
  };
});
const { mockSetHydrated } = jest.requireMock<{ mockSetHydrated: (hydrated: boolean) => void }>(
  '../src/state/places',
);

const HOME: Place = { id: 'h', name: 'Home', label: '1 Main St', lat: 37.7749, lon: -122.4194 };
const WORK: Place = { id: 'w', name: 'Office', label: '2 Market St', lat: 37.79, lon: -122.4 };
const mocked = jest.mocked(router);

describe('ShortcutRunner', () => {
  let alert: jest.SpiedFunction<typeof Alert.alert>;

  beforeEach(() => {
    jest.clearAllMocks();
    mocked.canGoBack.mockReturnValue(true);
    mocked.canDismiss.mockReturnValue(true);
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockSetHydrated(true);
    usePlaces.getState().clearAll();
    useTrip.getState().clear();
    useTrip.getState().setDriving(false);
    useTripHub.getState().endCarTrip();
    useSettings.getState().resetAll();
  });

  it('privacy-home opens the route preview to Home with Privacy route asked for', async () => {
    usePlaces.getState().setHome(HOME);
    useSettings.getState().set({ privacyRouteDefault: false });
    await render(<ShortcutRunner action="privacy-home" />);
    expect(useTrip.getState().destination).toEqual(HOME);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/route', params: { privacy: '1' } });
    // The saved choice is the driver's: a shortcut does not rewrite it.
    expect(useSettings.getState().privacyRouteDefault).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it('privacy-work opens the route preview to Work', async () => {
    usePlaces.getState().setWork(WORK);
    await render(<ShortcutRunner action="privacy-work" />);
    expect(useTrip.getState().destination).toEqual(WORK);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/route', params: { privacy: '1' } });
  });

  it('says how to set Home when there is none, on the search screen', async () => {
    await render(<ShortcutRunner action="privacy-home" />);
    expect(router.replace).toHaveBeenCalledWith('/search');
    expect(alert).toHaveBeenCalledWith(
      shortcutsStrings.homeNotSet.title,
      shortcutsStrings.homeNotSet.body,
      [{ text: shortcutsStrings.ok }],
    );
    expect(useTrip.getState().destination).toBeUndefined();
  });

  it('says how to set Work when there is none', async () => {
    usePlaces.getState().setHome(HOME);
    await render(<ShortcutRunner action="privacy-work" />);
    expect(alert.mock.calls[0]?.[0]).toBe(shortcutsStrings.workNotSet.title);
    expect(useTrip.getState().destination).toBeUndefined();
  });

  it('waits for saved places before deciding, so a cold start does not report Home as unset', async () => {
    mockSetHydrated(false);
    await render(<ShortcutRunner action="privacy-home" />);
    expect(router.replace).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();

    await act(async () => {
      usePlaces.getState().setHome(HOME);
      mockSetHydrated(true);
    });
    expect(useTrip.getState().destination).toEqual(HOME);
    expect(alert).not.toHaveBeenCalled();
  });

  it('drive starts Drive mode', async () => {
    await render(<ShortcutRunner action="drive" />);
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/navigate',
      params: { mode: 'drive' },
    });
  });

  it('cameras-nearby returns to the map and asks it to recenter on the driver', async () => {
    const before = useRecenterRequests.getState().count;
    await render(<ShortcutRunner action="cameras-nearby" />);
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(useRecenterRequests.getState().count).toBe(before + 1);
  });

  it('cameras-nearby opens the map when the link started the app', async () => {
    mocked.canDismiss.mockReturnValue(false);
    await render(<ShortcutRunner action="cameras-nearby" />);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('leaves a running trip alone and says why a route was not planned', async () => {
    usePlaces.getState().setHome(HOME);
    useTrip.getState().setDestination(WORK);
    useTrip.getState().setNavigating(true);
    await render(<ShortcutRunner action="privacy-home" />);
    expect(useTrip.getState().destination).toEqual(WORK);
    expect(router.back).toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(alert.mock.calls[0]?.[0]).toBe(shortcutsStrings.tripRunning.title);
  });

  it('returns to the trip when Drive is asked for while driving, on the phone or in the car', async () => {
    useTrip.getState().setDriving(true);
    const first = await render(<ShortcutRunner action="drive" />);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    await first.unmount();

    useTrip.getState().setDriving(false);
    useTripHub.getState().startCarTrip();
    await render(<ShortcutRunner action="drive" />);
    expect(router.back).toHaveBeenCalledTimes(2);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('acts once, even if it renders again', async () => {
    usePlaces.getState().setHome(HOME);
    const view = await render(<ShortcutRunner action="privacy-home" />);
    await view.rerender(<ShortcutRunner action="privacy-home" />);
    await act(async () => {
      usePlaces.getState().setWork(WORK);
    });
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('opens the map for an action it does not know', async () => {
    await render(<ShortcutRunner action="format-phone" />);
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(alert).not.toHaveBeenCalled();
  });
});
