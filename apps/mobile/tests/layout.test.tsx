import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router as appRouter } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import RootLayout from '../src/app/_layout';
import About from '../src/app/about';
import { strings } from '../src/i18n';
import { useLanguage } from '../src/i18n/language';
import { useTripHub } from '../src/nav/tripHub';
import { useCarTripScreen } from '../src/nav/useCarTripScreen';
import Onboarding from '../src/app/onboarding';
import { SETTINGS_STORAGE_KEY, useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@gorhom/bottom-sheet', () => jest.requireActual('@gorhom/bottom-sheet/mock'));
jest.mock('expo-location', () => ({ requestForegroundPermissionsAsync: jest.fn() }));

/** The phone's own look, which a "System" app follows. */
const mockPhone: { look: 'light' | 'dark' } = { look: 'light' };
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockPhone.look,
}));

function Home() {
  return <Text>map home</Text>;
}

const routes = {
  _layout: RootLayout,
  index: Home,
  onboarding: Onboarding,
  settings: () => <Text>settings</Text>,
  about: () => <Text>about</Text>,
  // Screens other engineers add; the layout lists them in the onboarded group.
  search: () => <Text>search</Text>,
  route: () => <Text>route</Text>,
  navigate: () => <Text>navigate</Text>,
};

describe('root layout', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
    await useSettings.persist.rehydrate();
  });

  it('sends a new user to onboarding, then to the map once onboarded', async () => {
    const router = await renderRouter(routes, { initialUrl: '/' });
    expect(router.getPathname()).toBe('/onboarding');
    expect(screen.queryByText('map home')).toBeNull();

    await act(async () => useSettings.getState().set({ onboarded: true }));
    expect(router.getPathname()).toBe('/');
    expect(screen.getByText('map home')).toBeTruthy();
  });

  it('keeps setup on the phone during a trip started in the car, then shows that trip', async () => {
    function Home() {
      useCarTripScreen();
      return <Text>map home</Text>;
    }
    useTripHub.getState().startCarTrip();
    try {
      const router = await renderRouter({ ...routes, index: Home }, { initialUrl: '/' });
      expect(router.getPathname()).toBe('/onboarding');
      await act(async () => useSettings.getState().set({ onboarded: true }));
      expect(router.getPathnameWithParams()).toBe('/navigate?mode=carplay');
      expect(useTripHub.getState().carTrip).not.toBeNull();
    } finally {
      await act(async () => useTripHub.getState().endCarTrip());
    }
  });

  it.each(['/about', '/search', '/navigate'])(
    'redirects a deep link to %s to onboarding until onboarded',
    async (url) => {
      const router = await renderRouter(routes, { initialUrl: url });
      expect(router.getPathname()).toBe('/onboarding');
    },
  );

  it('lets an onboarded user open screens directly', async () => {
    await AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ state: { onboarded: true }, version: 1 }),
    );
    await useSettings.persist.rehydrate();
    const router = await renderRouter(routes, { initialUrl: '/settings' });
    expect(router.getPathname()).toBe('/settings');
  });

  // iOS asks the native stack's top screen for the status bar style, and a screen without one
  // follows the phone's look: dark text on a dark map when the app is Dark and the phone Light.
  describe('status bar', () => {
    /** The style each native screen is given (react-native-screens' prop). */
    const styles = () =>
      screen.container
        .queryAll((node) => node.props.statusBarStyle !== undefined)
        .map((node) => node.props.statusBarStyle as string);
    afterEach(() => {
      mockPhone.look = 'light';
    });

    it.each([
      { app: 'dark', phone: 'light', bar: 'light' },
      { app: 'light', phone: 'dark', bar: 'dark' },
      { app: 'system', phone: 'dark', bar: 'light' },
      { app: 'system', phone: 'light', bar: 'dark' },
    ] as const)('is $bar with the app $app and the phone $phone', async ({ app, phone, bar }) => {
      mockPhone.look = phone;
      useSettings.getState().set({ onboarded: true, theme: app });
      await renderRouter(routes, { initialUrl: '/navigate' });
      expect(styles().length).toBeGreaterThan(0);
      expect(new Set(styles())).toEqual(new Set([bar]));
    });

    it('changes with the app’s look, while a screen is open', async () => {
      useSettings.getState().set({ onboarded: true, theme: 'light' });
      await renderRouter(routes, { initialUrl: '/' });
      expect(new Set(styles())).toEqual(new Set(['dark']));
      await act(async () => useSettings.getState().set({ theme: 'dark' }));
      expect(new Set(styles())).toEqual(new Set(['light']));
    });
  });

  describe('changing the language', () => {
    const mounts: Record<string, number> = {};
    const unmounts: Record<string, number> = {};
    /**
     * A screen that shows a translated word and counts how often it mounts and unmounts. Like
     * every screen in src/app, it follows the language with `useLanguage()`.
     */
    function Screen({ name }: { name: string }) {
      useLanguage();
      useEffect(() => {
        mounts[name] = (mounts[name] ?? 0) + 1;
        return () => {
          unmounts[name] = (unmounts[name] ?? 0) + 1;
        };
      }, [name]);
      return (
        <Text>
          {name}: {strings.common.back}
        </Text>
      );
    }
    const counted = {
      _layout: RootLayout,
      index: () => <Screen name="home" />,
      onboarding: Onboarding,
      settings: () => <Screen name="settings" />,
      about: About,
      search: () => <Screen name="search" />,
      route: () => <Screen name="route" />,
      navigate: () => <Screen name="navigate" />,
    };

    beforeEach(async () => {
      for (const k of Object.keys(mounts)) delete mounts[k];
      for (const k of Object.keys(unmounts)) delete unmounts[k];
      await AsyncStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({ state: { onboarded: true, language: 'en' }, version: 1 }),
      );
      await useSettings.persist.rehydrate();
    });

    afterEach(async () => {
      await act(async () => useSettings.getState().set({ language: 'system' }));
    });

    it('switches the words on screen in Settings, and stays in Settings', async () => {
      const router = await renderRouter(counted, { initialUrl: '/' });
      await act(async () => appRouter.push('/settings'));
      expect(screen.getByText('settings: Back')).toBeTruthy();

      await act(async () => useSettings.getState().set({ language: 'es' }));
      expect(router.getPathname()).toBe('/settings');
      expect(screen.getByText('settings: Atrás')).toBeTruthy();
      expect(screen.queryByText('settings: Back')).toBeNull();

      // Back still goes to the map, in the new language.
      await act(async () => appRouter.back());
      expect(router.getPathname()).toBe('/');
      expect(screen.getByText('home: Atrás')).toBeTruthy();
    });

    it('switches a real screen’s words', async () => {
      await renderRouter(counted, { initialUrl: '/about' });
      expect(screen.getByText('Free forever. No ads, no tracking, no accounts.')).toBeTruthy();
      const english = strings.about.license;
      await act(async () => useSettings.getState().set({ language: 'es' }));
      expect(screen.queryByText(english)).toBeNull();
      expect(screen.getByText(strings.about.license)).toBeTruthy();
      expect(strings.about.license).not.toBe(english);
    });

    it('never ends a trip being planned or driven', async () => {
      // The language can also change under a trip: "System" is read again whenever the app
      // comes back. Screens own their trip (the route preview clears it when it unmounts, the
      // navigation screen stops tracking), so none may be unmounted by a language change.
      const router = await renderRouter(counted, { initialUrl: '/' });
      await act(async () => appRouter.push('/search'));
      await act(async () => appRouter.push('/route'));
      await act(async () => appRouter.push('/navigate'));
      expect(screen.getByText('navigate: Back')).toBeTruthy();

      await act(async () => useSettings.getState().set({ language: 'es' }));
      expect(router.getPathname()).toBe('/navigate');
      expect(screen.getByText('navigate: Atrás')).toBeTruthy();
      expect(unmounts).toEqual({});
      expect(mounts).toMatchObject({ home: 1, search: 1, route: 1, navigate: 1 });
    });
  });

  it('has every screen follow the language itself', () => {
    // Screens are memoized by the navigator, so a language change reaches only screens that
    // subscribe to it. Keying the navigator instead would unmount them all, ending any trip.
    const dir = join(__dirname, '../src/app');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
      (f) => f.endsWith('.tsx') && !f.includes('_layout') && !f.includes('+'),
    );
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      expect([file, readFileSync(join(dir, file), 'utf8').includes('useLanguage()')]).toEqual([
        file,
        true,
      ]);
    }
  });
});
