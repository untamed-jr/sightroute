import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';

import { LiveActivityModule } from '../modules/live-activity';
import SettingsScreen from '../src/app/settings';
import { liveActivityStrings } from '../src/i18n/liveActivity';
import { useTripLiveActivity } from '../src/liveActivity/useTripLiveActivity';
import type { NavSnapshot } from '../src/nav/navigationSession';
import { useSettings } from '../src/state/settings';
import { eastRoute } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
}));
// An iOS build with the extension.
jest.mock('../modules/live-activity', () => ({
  LiveActivityModule: {
    isSupported: jest.fn(() => true),
    isEnabled: jest.fn(() => true),
    start: jest.fn(async () => true),
    update: jest.fn(async () => undefined),
    end: jest.fn(async () => undefined),
  },
}));

const native = LiveActivityModule as unknown as {
  isSupported: jest.Mock<() => boolean>;
  start: jest.Mock;
  update: jest.Mock;
  end: jest.Mock;
};

function snapshot(partial: Partial<NavSnapshot> = {}): NavSnapshot {
  return {
    mode: 'route',
    status: 'active',
    route: eastRoute(),
    progress: {
      shapeIndex: 0,
      snapped: { lat: 0, lon: 0 },
      offsetMeters: 0,
      distanceAlongMeters: 0,
      remainingMeters: 2000,
      remainingSeconds: 200,
      maneuverIndex: 1,
      distanceToManeuverMeters: 2000,
    },
    weakSignal: false,
    rerouting: false,
    rerouteUnavailable: false,
    rerouteDegraded: false,
    offRoute: false,
    stopsReached: 0,
    stopsAhead: 0,
    ...partial,
  };
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

describe('trip Live Activity', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    native.isSupported.mockReturnValue(true);
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
  });

  it('starts with the trip and ends when the trip’s screen goes away', async () => {
    const view = await renderHook(() => useTripLiveActivity(snapshot(), null, 'imperial'));
    await settle();
    expect(native.start).toHaveBeenCalledTimes(1);
    expect(native.end).not.toHaveBeenCalled();
    await view.unmount();
    await settle();
    expect(native.end).toHaveBeenCalledWith(null, 0);
  });

  it('shows the arrival, then lets it expire', async () => {
    const view = await renderHook(
      ({ nav }: { nav: NavSnapshot }) => useTripLiveActivity(nav, null, 'imperial'),
      { initialProps: { nav: snapshot() } },
    );
    await settle();
    await view.rerender({ nav: snapshot({ status: 'arrived' }) });
    await settle();
    await view.unmount();
    await settle();
    expect(native.end).toHaveBeenCalledTimes(1);
    expect(native.end).toHaveBeenCalledWith(
      expect.objectContaining({ instruction: 'You’ve arrived' }),
      expect.any(Number),
    );
    expect((native.end.mock.calls[0] as unknown[])[1]).toBeGreaterThan(0);
  });

  it('removes the activity at once when the driver ends the trip', async () => {
    const view = await renderHook(
      ({ nav }: { nav: NavSnapshot }) => useTripLiveActivity(nav, null, 'imperial'),
      { initialProps: { nav: snapshot() } },
    );
    await settle();
    await view.rerender({ nav: snapshot({ status: 'ended' }) });
    await settle();
    expect(native.end).toHaveBeenCalledWith(null, 0);
  });

  it('stays off when the setting is off', async () => {
    useSettings.getState().set({ liveActivity: false });
    const view = await renderHook(() => useTripLiveActivity(snapshot(), null, 'imperial'));
    await settle();
    await view.unmount();
    expect(native.start).not.toHaveBeenCalled();
    expect(native.end).not.toHaveBeenCalled();
  });
});

describe('“Show trip on Lock Screen” setting', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
  });

  it('is on by default and stored on the phone', async () => {
    native.isSupported.mockReturnValue(true);
    await render(<SettingsScreen />);
    const toggle = screen.getByRole('switch', { name: liveActivityStrings.setting });
    expect(useSettings.getState().liveActivity).toBe(true);
    await fireEvent.press(toggle);
    expect(useSettings.getState().liveActivity).toBe(false);
    const stored = JSON.parse((await AsyncStorage.getItem('sightroute.settings.v1')) ?? '{}') as {
      state: { liveActivity: boolean };
    };
    expect(stored.state.liveActivity).toBe(false);
  });

  it('is not offered where there is no Live Activity (Android, builds without the extension)', async () => {
    native.isSupported.mockReturnValue(false);
    await render(<SettingsScreen />);
    expect(screen.queryByRole('switch', { name: liveActivityStrings.setting })).toBeNull();
  });
});
