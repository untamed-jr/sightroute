import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Platform, Settings } from 'react-native';

import { SCREENSHOT_MODE } from './mode';
import { screenshotLinkPath } from './scenes';

/**
 * The launch argument that names the scene: `simctl launch <device> <bundle id> -screenshotLink
 * sightroute://screenshot/<scene>?...`. iOS puts `-key value` launch arguments in the app's user
 * defaults, for that launch only. Opening the link with `simctl openurl` instead makes iOS ask
 * "Open in Sightroute?" first, which nobody is there to answer.
 */
export const LAUNCH_LINK_KEY = 'screenshotLink';

/** The scene's in-app route from the launch argument, or null. Always null outside screenshot mode. */
export function screenshotLaunchPath(): string | null {
  if (!SCREENSHOT_MODE || Platform.OS !== 'ios') return null;
  const link: unknown = Settings.get(LAUNCH_LINK_KEY);
  return typeof link === 'string' ? screenshotLinkPath(link) : null;
}

/** Opens the scene the app was launched with, once its screens exist (`ready`). */
export function useScreenshotLaunch(ready: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    const path = screenshotLaunchPath();
    if (path) router.replace(path);
  }, [ready, router]);
}
