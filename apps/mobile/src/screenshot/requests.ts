import { create } from 'zustand';

/**
 * What a screenshot scene asks of the screen it opens (`ScreenshotRunner`). In memory only, and
 * only ever set in screenshot mode; each screen takes its request once.
 */
export interface ScreenshotRequests {
  /** Home map: select the nearest plate reader that has a direction and names no operator. */
  selectCamera: boolean;
  /** Home map: show the driver at this zoom. */
  zoom: number | null;
  /** Route preview: start the recommended route once it is planned, as Go does. */
  autoGo: boolean;
  /** Search: type this. */
  query: string | null;
  /** Settings: open scrolled to the end ("Your data"). */
  settingsAtEnd: boolean;
}

const NONE: ScreenshotRequests = {
  selectCamera: false,
  zoom: null,
  autoGo: false,
  query: null,
  settingsAtEnd: false,
};

export const useScreenshotRequests = create<ScreenshotRequests>(() => ({ ...NONE }));

export function setScreenshotRequests(requests: Partial<ScreenshotRequests>): void {
  useScreenshotRequests.setState({ ...NONE, ...requests });
}

/** Reads one request and clears it, so it is acted on once. */
export function takeScreenshotRequest<K extends keyof ScreenshotRequests>(
  key: K,
): ScreenshotRequests[K] {
  const value = useScreenshotRequests.getState()[key];
  useScreenshotRequests.setState({ [key]: NONE[key] } as Partial<ScreenshotRequests>);
  return value;
}
