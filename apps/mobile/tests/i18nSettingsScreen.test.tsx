import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import SettingsScreen from '../src/app/settings';
import { strings } from '../src/i18n';
import { getLanguage } from '../src/i18n/language';
import { useCameraDataStatus } from '../src/state/cameraData';
import { useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/alerts/lockScreenAlerts', () => ({
  lockScreenAlertsSupported: () => false,
  requestLockScreenAlertPermission: jest.fn(async () => true),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
}));

// A reference taken before any language change, the way screens do at module level.
const s = strings.settings;
const radio = (name: RegExp) =>
  within(screen.getByTestId('settings-language')).getByRole('radio', { name });

describe('Settings → Language', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
    useCameraDataStatus.setState({ status: 'bundled' }, true);
  });
  afterEach(async () => {
    await act(async () => useSettings.getState().set({ language: 'system' }));
  });

  it('offers System, English and Español, with System chosen to begin with', async () => {
    await render(<SettingsScreen />);
    expect(radio(/System/)).toBeOnTheScreen();
    expect(radio(/English/)).toBeOnTheScreen();
    expect(radio(/Español/)).toBeOnTheScreen();
    expect(useSettings.getState().language).toBe('system');
  });

  it('changes the words on the screen at once, saves the choice, and can change back', async () => {
    await render(<SettingsScreen />);
    expect(screen.getByText('Language')).toBeOnTheScreen();

    await fireEvent.press(radio(/Español/));
    expect(useSettings.getState().language).toBe('es');
    expect(getLanguage()).toBe('es');
    expect(s.title).toBe('Ajustes');
    expect(screen.getByText('Idioma')).toBeOnTheScreen();
    expect(screen.getAllByText('Ruta privada').length).toBeGreaterThan(0);

    await fireEvent.press(radio(/English/));
    expect(useSettings.getState().language).toBe('en');
    expect(screen.getByText('Language')).toBeOnTheScreen();
  });
});
