import { useLocalSearchParams } from 'expo-router';

import { useLanguage } from '../../i18n/language';
import { ScreenshotRunner } from '../../screenshot/ScreenshotRunner';

/**
 * `sightroute://screenshot/<scene>`: sets up one App Store screenshot. Reachable only in a build
 * made with `EXPO_PUBLIC_SCREENSHOT_MODE=1` (`src/screenshot/mode.ts`).
 */
export default function ScreenshotScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const { scene, ...params } = useLocalSearchParams<{
    scene?: string;
    lang?: string;
    to?: string;
    name?: string;
    q?: string;
  }>();
  return <ScreenshotRunner scene={scene} params={params} />;
}
