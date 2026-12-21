import { SCREENSHOT_MODE } from '../screenshot/mode';
import { externalLinkPath } from '../shortcuts/links';

/**
 * expo-router calls this for every link the system opens into the app (a web page, another app,
 * a widget), at launch and while running, and never for navigation inside the app. Any page can
 * open a `sightroute://` link, so a link may only land where nothing is sent or tracked without a
 * tap (see `externalLinkPath`).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return externalLinkPath(path, { screenshotMode: SCREENSHOT_MODE });
}
