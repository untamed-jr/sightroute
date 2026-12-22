import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo } from 'react';
import { AppState, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
// Registers the trip location task and clears any left over from a previous run.
import '../nav/locationTask';
import { refreshLanguage } from '../i18n/language';
import { useScreenshotLaunch } from '../screenshot/launchLink';
import { SCREENSHOT_MODE } from '../screenshot/mode';
import { useShortcutLinks } from '../shortcuts/useShortcutLinks';
import { useSettings, useSettingsHydrated } from '../state/settings';
import { FONT_SOURCES } from '../theme/fonts';
import { useTheme } from '../theme/useTheme';

// Keep the splash screen up until stored settings are read and Inter is loaded, so the first
// frame is already the right screen (onboarding or map) in the right theme and font.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const hydrated = useSettingsHydrated();
  // If Inter fails to load, carry on in the system font rather than hold the splash screen.
  const [fontsLoaded, fontError] = useFonts(FONT_SOURCES);
  const ready = hydrated && (fontsLoaded || fontError !== null);
  const onboarded = useSettings((s) => s.onboarded);
  const { scheme, colors } = useTheme();

  const navigationTheme = useMemo<Theme>(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: scheme === 'dark',
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.background,
        card: colors.surface,
        text: colors.text,
        border: colors.border,
        notification: colors.alert,
      },
    };
  }, [scheme, colors]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => undefined);
  }, [colors.background]);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  // "System" follows the phone: look again when the app comes back (the language may have changed).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshLanguage();
    });
    return () => subscription.remove();
  }, []);

  // Siri and Shortcuts hand their link over here once the screens exist.
  useShortcutLinks(ready);
  // App Store screenshots: the scene named at launch. Does nothing in any other build.
  useScreenshotLaunch(ready);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={[styles.fill, { backgroundColor: colors.background }]}>
      <SafeAreaProvider>
        <ThemeProvider value={navigationTheme}>
          <BottomSheetModalProvider>
            <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
            {/* A new language reaches each screen through its own `useLanguage()`: the
                navigator memoizes screens, and remounting them instead (a key on the Stack)
                would end a trip being planned or driven, whose screens own it. */}
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
                // On iOS the native stack's screens decide the status bar, not <StatusBar>:
                // without this they follow the phone's look instead of the app's.
                statusBarStyle: scheme === 'dark' ? 'light' : 'dark',
              }}
            >
              {/* Until onboarding is done, every screen below redirects to it. Protected only
                  covers screens listed here, so every new route must be added to this group. */}
              <Stack.Protected guard={!onboarded}>
                <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
              </Stack.Protected>
              <Stack.Protected guard={onboarded} redirectTo="onboarding">
                <Stack.Screen name="index" />
                <Stack.Screen name="settings" />
                <Stack.Screen name="about" />
                <Stack.Screen name="offline-speed-limits" />
                <Stack.Screen name="search" />
                <Stack.Screen name="route" />
                <Stack.Screen name="navigate" />
                {/* Links from Siri, Shortcuts and the widgets: they act, then move on. */}
                <Stack.Screen name="drive" options={{ animation: 'none' }} />
                <Stack.Screen name="shortcut/[action]" options={{ animation: 'none' }} />
              </Stack.Protected>
              {/* App Store screenshots: only in a build made with EXPO_PUBLIC_SCREENSHOT_MODE=1.
                  It finishes onboarding itself, so it is outside the onboarding guard. */}
              <Stack.Protected guard={SCREENSHOT_MODE}>
                <Stack.Screen name="screenshot/[scene]" options={{ animation: 'none' }} />
              </Stack.Protected>
            </Stack>
          </BottomSheetModalProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
