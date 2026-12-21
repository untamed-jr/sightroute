/**
 * Whether a build-time flag value turns screenshot mode on. Only the exact string `1` does.
 */
export function isScreenshotFlag(value: string | undefined): boolean {
  return value === '1';
}

/**
 * Screenshot mode: the App Store screenshot pipeline (`.github/workflows/store-screenshots.yml`)
 * builds the app with `EXPO_PUBLIC_SCREENSHOT_MODE=1`, which lets `sightroute://screenshot/<scene>`
 * links (and the launch argument in `launchLink.ts`) set up a known screen (`src/screenshot/scenes.ts`). Off in every other build: store
 * builds (`eas-build.yml`, `eas.json`) never set the flag, and a test checks that.
 *
 * Read with dot access on `process.env` so Expo inlines the value when it bundles the app.
 */
export const SCREENSHOT_MODE: boolean = isScreenshotFlag(process.env.EXPO_PUBLIC_SCREENSHOT_MODE);
