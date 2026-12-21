import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, type Camera } from '@sightroute/core';
import { render } from '@testing-library/react-native';
import { Settings } from 'react-native';
import { router } from 'expo-router';

import { redirectSystemPath } from '../src/app/+native-intent';
import { screenshotCamera } from '../src/screenshot/camera';
import { LAUNCH_LINK_KEY, screenshotLaunchPath } from '../src/screenshot/launchLink';
import { isScreenshotFlag, SCREENSHOT_MODE } from '../src/screenshot/mode';
import { useScreenshotRequests } from '../src/screenshot/requests';
import {
  DEFAULT_DESTINATION,
  DEFAULT_QUERY,
  SCREENSHOT_SCENES,
  parseSceneParams,
  planScene,
  screenshotLinkPath,
} from '../src/screenshot/scenes';
import { externalLinkPath } from '../src/shortcuts/links';
import { useSettings } from '../src/state/settings';
import { useTrip } from '../src/state/trip';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
// The native defaults behind `Settings` don't exist in Jest.
jest.mock('react-native/Libraries/Settings/Settings', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));
jest.mock('expo-router', () => {
  const router = { replace: jest.fn() };
  return {
    router,
    useRouter: () => router,
    Redirect: ({ href }: { href: string }) => {
      const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
      return <Text testID="redirect">{href}</Text>;
    },
  };
});
// The runner is tested as a screenshot build would run it; everything else here checks that
// the real flag is off.
jest.mock('../src/screenshot/mode', () => {
  const actual =
    jest.requireActual<typeof import('../src/screenshot/mode')>('../src/screenshot/mode');
  // A getter, set with defineProperty: an object spread would read it once, at mock time.
  return Object.defineProperties(
    { isScreenshotFlag: actual.isScreenshotFlag, actualMode: actual.SCREENSHOT_MODE },
    {
      SCREENSHOT_MODE: {
        enumerable: true,
        get: () => (globalThis as { mockScreenshotMode?: boolean }).mockScreenshotMode ?? false,
      },
    },
  );
});
const { actualMode } = jest.requireMock<{ actualMode: boolean }>('../src/screenshot/mode');

function setMode(on: boolean) {
  (globalThis as { mockScreenshotMode?: boolean }).mockScreenshotMode = on;
}

const REPO = join(__dirname, '..', '..', '..');

describe('the scene named at launch', () => {
  const link = 'sightroute://screenshot/route?lang=es&name=Palace%20of%20Fine%20Arts';
  const get = jest.mocked(Settings.get);
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation((key) => (key === LAUNCH_LINK_KEY ? link : undefined));
  });
  afterEach(() => setMode(false));

  it('opens in screenshot mode', () => {
    setMode(true);
    expect(screenshotLaunchPath()).toBe('/screenshot/route?lang=es&name=Palace%20of%20Fine%20Arts');
  });

  it('is ignored in every other build', () => {
    setMode(false);
    expect(screenshotLaunchPath()).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('is ignored when missing or not a scene', () => {
    setMode(true);
    get.mockImplementation(() => undefined);
    expect(screenshotLaunchPath()).toBeNull();
    get.mockImplementation(() => 'sightroute://settings');
    expect(screenshotLaunchPath()).toBeNull();
  });
});

describe('screenshot mode is off by default', () => {
  it('is off when the build sets no flag', () => {
    expect(process.env.EXPO_PUBLIC_SCREENSHOT_MODE).toBeUndefined();
    expect(actualMode).toBe(false);
    expect(SCREENSHOT_MODE).toBe(false);
  });

  it('turns on only for the exact value 1', () => {
    expect(isScreenshotFlag('1')).toBe(true);
    for (const value of [undefined, '', '0', 'true', 'yes', ' 1']) {
      expect(isScreenshotFlag(value)).toBe(false);
    }
  });

  it('store builds never set the flag', () => {
    for (const file of [
      'apps/mobile/eas.json',
      'apps/mobile/app.config.ts',
      '.github/workflows/eas-build.yml',
    ]) {
      expect(readFileSync(join(REPO, file), 'utf8')).not.toContain('SCREENSHOT_MODE');
    }
  });

  it('a screenshot link from outside opens the map, not a scene', () => {
    expect(externalLinkPath('sightroute://screenshot/route')).toBe('/');
    expect(externalLinkPath('/screenshot/route?lang=es')).toBe('/');
    expect(redirectSystemPath({ path: 'sightroute://screenshot/route', initial: true })).toBe('/');
  });

  it('the screenshot screen sends a non-screenshot build to the map', async () => {
    setMode(false);
    const view = await render(<ScreenshotRunnerUnderTest scene="route" />);
    expect(view.getByTestId('redirect').props.children).toBe('/');
    expect(useSettings.getState().onboarded).toBe(false);
  });
});

describe('screenshot links (screenshot mode on)', () => {
  it('opens the scene screen with the valid options only', () => {
    expect(externalLinkPath('sightroute://screenshot/map', { screenshotMode: true })).toBe(
      '/screenshot/map',
    );
    expect(
      screenshotLinkPath(
        'sightroute://screenshot/route?lang=es&to=37.8,-122.45&name=City%20Hall&evil=1',
      ),
    ).toBe('/screenshot/route?lang=es&to=37.8%2C-122.45&name=City%20Hall');
    expect(screenshotLinkPath('/screenshot/search?q=%3Cscript%3E')).toBe('/screenshot/search');
    expect(screenshotLinkPath('sightroute://screenshot/nope')).toBeNull();
    expect(screenshotLinkPath('sightroute://screenshot/map/extra')).toBeNull();
    expect(screenshotLinkPath('https://example.com/screenshot/map')).toBeNull();
  });

  it('leaves the other links as they were', () => {
    expect(externalLinkPath('sightroute://drive', { screenshotMode: true })).toBe(
      '/shortcut/drive',
    );
    expect(externalLinkPath('sightroute://route', { screenshotMode: true })).toBe('/');
  });
});

describe('scenes', () => {
  it('every scene opens a screen', () => {
    const params = parseSceneParams({});
    for (const scene of SCREENSHOT_SCENES) {
      const plan = planScene(scene, params);
      expect(['/', '/search', '/route', '/settings', '/navigate']).toContain(plan.href);
      expect(plan.language).toBe('en');
    }
    expect(planScene('drive', params)).toMatchObject({
      href: '/navigate',
      params: { mode: 'drive' },
      theme: 'dark',
    });
    expect(planScene('navigate', params)).toMatchObject({ href: '/route', autoGo: true });
    expect(planScene('heatmap', params).mapHeatmap).toBe(true);
    expect(planScene('privacy', params)).toMatchObject({ href: '/settings', settingsAtEnd: true });
  });

  it('reads the options, falling back to the defaults', () => {
    expect(parseSceneParams({})).toEqual({
      language: 'en',
      destination: DEFAULT_DESTINATION,
      query: DEFAULT_QUERY,
    });
    const p = parseSceneParams({
      lang: 'es',
      to: '33.75,-84.39',
      name: 'Centennial Park',
      q: 'museo',
    });
    expect(p.language).toBe('es');
    expect(p.destination).toMatchObject({ lat: 33.75, lon: -84.39, name: 'Centennial Park' });
    expect(p.query).toBe('museo');
    expect(parseSceneParams({ to: '999,0' }).destination).toEqual(DEFAULT_DESTINATION);
  });
});

describe('screenshotCamera', () => {
  const at = { lat: 37.7765, lon: -122.4172 };
  const cam = (id: string, lat: number, extra: Partial<Camera> = {}): Camera => ({
    id,
    lat,
    lon: at.lon,
    type: 'alpr',
    directions: [0],
    ...extra,
  });

  it('picks the nearest plate reader with a direction and no operator', () => {
    const index = new CameraIndex([
      cam('operated', 37.7766, { operator: 'Some agency' }),
      cam('branded', 37.7767, { brand: 'Some brand' }),
      cam('no-direction', 37.7768, { directions: undefined }),
      cam('speed', 37.7769, { type: 'speed' }),
      cam('far', 37.78),
      cam('near', 37.777),
    ]);
    expect(screenshotCamera(index, at)?.id).toBe('near');
  });

  it('finds nothing where there is nothing to show', () => {
    expect(screenshotCamera(new CameraIndex([]), at)).toBeUndefined();
  });
});

describe('ScreenshotRunner (screenshot mode on)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setMode(true);
    useSettings.getState().resetAll();
    useTrip.getState().clear();
  });

  it('finishes onboarding, sets the look and opens the route preview', async () => {
    await render(<ScreenshotRunnerUnderTest scene="navigate" params={{ lang: 'es' }} />);
    const settings = useSettings.getState();
    expect(settings).toMatchObject({ onboarded: true, theme: 'dark', language: 'es' });
    expect(useTrip.getState().destination).toEqual(DEFAULT_DESTINATION);
    expect(useScreenshotRequests.getState().autoGo).toBe(true);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/route', params: { privacy: '1' } });
    useSettings.getState().set({ language: 'system' });
  });

  it('asks the map for a camera', async () => {
    await render(<ScreenshotRunnerUnderTest scene="camera" />);
    expect(useScreenshotRequests.getState().selectCamera).toBe(true);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('sends an unknown scene to the map', async () => {
    const view = await render(<ScreenshotRunnerUnderTest scene="nope" />);
    expect(view.getByTestId('redirect').props.children).toBe('/');
    expect(router.replace).not.toHaveBeenCalled();
  });
});

function ScreenshotRunnerUnderTest({
  scene,
  params = {},
}: {
  scene: string;
  params?: Record<string, unknown>;
}) {
  const { ScreenshotRunner } = jest.requireActual<
    typeof import('../src/screenshot/ScreenshotRunner')
  >('../src/screenshot/ScreenshotRunner');
  return <ScreenshotRunner scene={scene} params={params} />;
}
