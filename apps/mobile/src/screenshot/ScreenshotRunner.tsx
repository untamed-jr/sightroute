import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useSettings } from '../state/settings';
import { useTrip } from '../state/trip';
import { useTheme } from '../theme/useTheme';
import { SCREENSHOT_MODE } from './mode';
import { setScreenshotRequests } from './requests';
import { isScreenshotScene, parseSceneParams, planScene, type ScenePlan } from './scenes';

/**
 * Sets the app up for one App Store screenshot, then hands over to the real screen: the theme
 * and language a driver would pick in Settings, onboarding done, and the destination or search a
 * driver would enter. Nothing on screen is drawn by this file. Only in screenshot mode; in any
 * other build it goes straight to the map.
 */
export function ScreenshotRunner({
  scene,
  params,
}: {
  scene: string | undefined;
  params: Record<string, unknown>;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const onboarded = useSettings((s) => s.onboarded);
  const [plan, setPlan] = useState<ScenePlan | null>(null);
  const opened = useRef(false);

  // Step 1: the settings and requests the scene needs.
  useEffect(() => {
    if (!SCREENSHOT_MODE || !isScreenshotScene(scene)) return;
    const next = planScene(scene, parseSceneParams(params));
    useTrip.getState().clear();
    useSettings.getState().set({
      onboarded: true,
      theme: next.theme,
      language: next.language,
      mapHeatmap: next.mapHeatmap,
      units: 'imperial',
      showSpeedLimit: true,
      privacyRouteDefault: true,
    });
    setScreenshotRequests({
      selectCamera: next.map?.selectCamera ?? false,
      zoom: next.map?.zoom ?? null,
      autoGo: next.autoGo ?? false,
      query: next.query ?? null,
      settingsAtEnd: next.settingsAtEnd ?? false,
    });
    if (next.destination) useTrip.getState().setDestination(next.destination);
    setPlan(next);
    // Once per opening of this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  // Step 2: open the screen, once onboarding no longer guards it.
  useEffect(() => {
    if (!plan || !onboarded || opened.current) return;
    opened.current = true;
    router.replace(plan.params ? { pathname: plan.href, params: plan.params } : plan.href);
  }, [plan, onboarded, router]);

  if (!SCREENSHOT_MODE || !isScreenshotScene(scene)) return <Redirect href="/" />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="screenshot-runner" />
  );
}
