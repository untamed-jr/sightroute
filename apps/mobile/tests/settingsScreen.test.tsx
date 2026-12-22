import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';
import SettingsScreen from '../src/app/settings';
import { formatUpdatedAgo } from '../src/components/CameraDataStatusRow';
import { strings } from '../src/i18n';
import { accessibilityStrings } from '../src/i18n/accessibility';
import { mapStrings } from '../src/i18n/map';
import { useCameraDataStatus } from '../src/state/cameraData';
import { usePlaces } from '../src/state/places';
import { DEFAULT_SETTINGS, useSettings } from '../src/state/settings';
import { requestLockScreenAlertPermission } from '../src/alerts/lockScreenAlerts';
import { notificationStrings } from '../src/i18n/notifications';
import { testVoice } from '../src/nav/voice';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/alerts/lockScreenAlerts', () => ({
  lockScreenAlertsSupported: () => true,
  requestLockScreenAlertPermission: jest.fn(async () => true),
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
}));

jest.mock('../src/nav/voice', () => ({ testVoice: jest.fn() }));

const s = strings.settings;

describe('settings screen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
    useCameraDataStatus.setState({ status: 'bundled' }, true);
  });

  it('toggles alert options and camera types', async () => {
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByRole('switch', { name: s.alertVoice }));
    expect(useSettings.getState().alertVoice).toBe(false);

    await fireEvent.press(screen.getByRole('switch', { name: strings.cameraTypes.speed }));
    expect(useSettings.getState().alertTypes).toEqual(['alpr', 'red_light']);
    // Alerts only: the map still shows speed cameras.
    expect(useSettings.getState().mapCameraTypes).toEqual(['alpr', 'speed', 'red_light']);
    expect(screen.getByText(mapStrings.settingsAlertTypesNote)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('switch', { name: strings.cameraTypes.speed }));
    expect(useSettings.getState().alertTypes).toEqual(['alpr', 'speed', 'red_light']);
  });

  it('turns automatic driving alerts off and on, on by default', async () => {
    await render(<SettingsScreen />);
    const toggle = screen.getByRole('switch', { name: s.autoDriveAlerts });
    expect(toggle).toBeChecked();
    await fireEvent.press(toggle);
    expect(useSettings.getState().autoDriveAlerts).toBe(false);
    await fireEvent.press(screen.getByRole('switch', { name: s.autoDriveAlerts }));
    expect(useSettings.getState().autoDriveAlerts).toBe(true);
  });

  it('Test voice speaks a line and says where it played, or why not', async () => {
    const test = jest.mocked(testVoice);
    await render(<SettingsScreen />);
    expect(screen.getByText(s.testVoiceHint)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('settings-test-voice'));
    expect(screen.getByText(s.testVoicePlaying)).toBeOnTheScreen();
    await act(async () => test.mock.lastCall![0]({ outcome: 'spoken', output: 'carplay' }));
    expect(screen.getByText(s.testVoiceDone.carplay)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('settings-test-voice'));
    await act(async () => test.mock.lastCall![0]({ outcome: 'call' }));
    expect(screen.getByText(s.testVoiceCall)).toBeOnTheScreen();
  });

  describe('Alert on Apple Watch and Lock Screen', () => {
    const n = notificationStrings;
    const ask = jest.mocked(requestLockScreenAlertPermission);

    it('is off by default and asks for permission only when turned on', async () => {
      ask.mockClear();
      await render(<SettingsScreen />);
      const toggle = screen.getByRole('switch', { name: n.setting });
      expect(toggle).not.toBeChecked();
      expect(ask).not.toHaveBeenCalled();

      ask.mockResolvedValueOnce(true);
      await act(async () => {
        fireEvent.press(toggle);
      });
      expect(ask).toHaveBeenCalledTimes(1);
      expect(useSettings.getState().alertNotifications).toBe(true);

      await act(async () => {
        fireEvent.press(screen.getByRole('switch', { name: n.setting }));
      });
      expect(useSettings.getState().alertNotifications).toBe(false);
      expect(ask).toHaveBeenCalledTimes(1);
    });

    it('stays off and says how to allow notifications when permission is refused', async () => {
      ask.mockResolvedValueOnce(false);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await render(<SettingsScreen />);
      await act(async () => {
        fireEvent.press(screen.getByRole('switch', { name: n.setting }));
      });
      expect(useSettings.getState().alertNotifications).toBe(false);
      expect(alert).toHaveBeenCalledWith(n.deniedTitle, n.deniedBody, expect.any(Array));
      alert.mockRestore();
    });
  });

  it('turns the Route options on and off, all off by default', async () => {
    await render(<SettingsScreen />);
    expect(screen.getByText(s.sections.routeOptions)).toBeOnTheScreen();
    for (const name of [s.avoidTolls, s.avoidHighways, s.avoidFerries]) {
      expect(screen.getByRole('switch', { name, checked: false })).toBeOnTheScreen();
    }
    await fireEvent.press(screen.getByRole('switch', { name: s.avoidTolls }));
    await fireEvent.press(screen.getByRole('switch', { name: s.avoidFerries }));
    expect(useSettings.getState()).toMatchObject({
      avoidTolls: true,
      avoidHighways: false,
      avoidFerries: true,
    });
    expect(screen.getByText(s.routeOptionsNote)).toBeOnTheScreen();
  });

  it('turns the accessibility options on and off, both off by default', async () => {
    const a = accessibilityStrings.settings;
    await render(<SettingsScreen />);
    expect(screen.getByText(a.section)).toBeOnTheScreen();
    const large = screen.getByRole('switch', { name: a.largeGuidance, checked: false });
    const shapes = screen.getByRole('switch', { name: a.shapedPins, checked: false });
    expect(large.props.accessibilityHint).toBe(a.largeGuidanceHint);
    expect(shapes.props.accessibilityHint).toBe(a.shapedPinsHint);
    await fireEvent.press(large);
    await fireEvent.press(shapes);
    expect(useSettings.getState()).toMatchObject({ largeGuidance: true, shapedCameraPins: true });
    expect(screen.getByRole('switch', { name: a.largeGuidance, checked: true })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('switch', { name: a.shapedPins }));
    expect(useSettings.getState().shapedCameraPins).toBe(false);
  });

  it('switches units, theme and alert distance', async () => {
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByRole('radio', { name: `${s.units}: Kilometers` }));
    expect(useSettings.getState().units).toBe('metric');
    await fireEvent.press(screen.getByRole('radio', { name: `${s.theme}: Dark` }));
    expect(useSettings.getState().theme).toBe('dark');
    await fireEvent.press(screen.getByRole('radio', { name: `${s.alertDistance}: 800 m` }));
    expect(useSettings.getState().alertDistanceMeters).toBe(800);
  });

  it('shows camera data status published by the data loader', async () => {
    const onRefresh = jest.fn();
    await render(<SettingsScreen />);
    expect(screen.getByText(strings.cameraData.bundled)).toBeTruthy();

    await act(async () =>
      useCameraDataStatus.setState({
        status: 'ready',
        generatedAt: new Date(Date.now() - 2.5 * 86_400_000).toISOString(),
        count: 48212,
        onRefresh,
      }),
    );
    expect(screen.getByText('Updated 2 days ago · 48,212 cameras')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: strings.cameraData.refresh }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});

describe('settings screen data actions', () => {
  function pressConfirm(label: string) {
    const alert = jest.mocked(Alert.alert);
    const buttons = alert.mock.calls.at(-1)?.[2] as AlertButton[] | undefined;
    const button = buttons?.find((b) => b.text === label);
    if (!button?.onPress) throw new Error(`no ${label} button`);
    button.onPress();
  }

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  it('clears recent searches and favorites after confirming', async () => {
    usePlaces.getState().addRecent({ id: 'a', name: 'A', label: 'A', lat: 1, lon: 1 });
    usePlaces.getState().setHome({ id: 'h', name: 'H', label: 'H', lat: 1, lon: 1 });
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: s.clearPlaces }));
    expect(usePlaces.getState().recents).toHaveLength(1);
    await act(async () => pressConfirm(s.clearPlacesConfirm));
    expect(usePlaces.getState().recents).toEqual([]);
    expect(usePlaces.getState().home).toBeUndefined();
  });

  it('resets settings in one write without leaving onboarding done', async () => {
    useSettings.getState().set({
      units: 'metric',
      alertVoice: false,
      alertTypes: ['alpr'],
      mapCameraTypes: ['speed'],
      onboarded: true,
    });
    const seen: boolean[] = [];
    const unsubscribe = useSettings.subscribe((state) => seen.push(state.onboarded));
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: s.resetSettings }));
    await act(async () => pressConfirm(s.resetSettingsConfirm));
    unsubscribe();

    const { set: _set, resetAll: _reset, ...data } = useSettings.getState();
    expect(data).toEqual({ ...DEFAULT_SETTINGS, onboarded: true });
    expect(seen).toEqual([true]);
  });
});

describe('formatUpdatedAgo', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('words the age of the dataset', () => {
    expect(formatUpdatedAgo('2026-12-18T01:00:00Z', now)).toBe('Updated today');
    expect(formatUpdatedAgo('2026-12-17T08:00:00Z', now)).toBe('Updated yesterday');
    expect(formatUpdatedAgo('2026-12-11T12:00:00Z', now)).toBe('Updated 7 days ago');
    expect(formatUpdatedAgo('not a date', now)).toBeUndefined();
  });
});
