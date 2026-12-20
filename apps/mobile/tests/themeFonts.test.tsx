import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderRouter, screen } from 'expo-router/testing-library';
import * as SplashScreen from 'expo-splash-screen';
import { Text } from 'react-native';

import RootLayout from '../src/app/_layout';
import { SETTINGS_STORAGE_KEY, useSettings } from '../src/state/settings';
import { typography } from '../src/theme/tokens';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@gorhom/bottom-sheet', () => jest.requireActual('@gorhom/bottom-sheet/mock'));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => undefined),
}));
const mockFonts: { result: [boolean, Error | null] } = { result: [false, null] };
jest.mock('expo-font', () => ({ useFonts: jest.fn(() => mockFonts.result) }));

/** The weight each style had before Inter, as the Inter family for that weight. */
const EXPECTED_FAMILY: Record<keyof typeof typography, string> = {
  title: 'Inter_700Bold',
  heading: 'Inter_600SemiBold',
  body: 'Inter_400Regular',
  bodyStrong: 'Inter_600SemiBold',
  label: 'Inter_700Bold',
  caption: 'Inter_400Regular',
  overline: 'Inter_600SemiBold',
};

describe('typography', () => {
  it.each(Object.entries(typography))(
    '%s names its Inter weight and no fontWeight',
    (name, style) => {
      expect(style.fontFamily).toBe(EXPECTED_FAMILY[name as keyof typeof typography]);
      expect((style as { fontWeight?: string }).fontWeight).toBeUndefined();
    },
  );
});

describe('root layout and fonts', () => {
  const routes = {
    _layout: RootLayout,
    index: () => <Text>map home</Text>,
    onboarding: () => <Text>onboarding</Text>,
    settings: () => <Text>settings</Text>,
    about: () => <Text>about</Text>,
    search: () => <Text>search</Text>,
    route: () => <Text>route</Text>,
    navigate: () => <Text>navigate</Text>,
  };

  beforeEach(async () => {
    jest.mocked(SplashScreen.hideAsync).mockClear();
    await AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ state: { onboarded: true }, version: 1 }),
    );
    await useSettings.persist.rehydrate();
  });

  it('keeps the splash screen up and renders no screen until Inter loads', async () => {
    mockFonts.result = [false, null];
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.queryByText('map home')).toBeNull();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  });

  it('renders and hides the splash screen once Inter is loaded', async () => {
    mockFonts.result = [true, null];
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByText('map home')).toBeTruthy();
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
  });

  it('falls back to the system font rather than hang if Inter fails to load', async () => {
    mockFonts.result = [false, new Error('no font')];
    await renderRouter(routes, { initialUrl: '/' });
    expect(screen.getByText('map home')).toBeTruthy();
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
  });
});
