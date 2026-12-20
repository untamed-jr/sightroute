import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ExpoConfig } from 'expo/config';

const ENV_KEYS = [
  'EXPO_PUBLIC_RELAY_URL',
  'EXPO_PUBLIC_RELAY_TOKEN',
  'SIGHTROUTE_CARPLAY',
  'SIGHTROUTE_LIVE_ACTIVITY',
  'APPLE_TEAM_ID',
] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function loadConfig(): ExpoConfig {
  let config: ExpoConfig | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../app.config') as { default: (ctx: { config: object }) => ExpoConfig };
    config = mod.default({ config: {} });
  });
  if (!config) throw new Error('app.config did not load');
  return config;
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('app.config relay URL', () => {
  it('has no relay URL when the build does not set one, so nothing is sent to a host we do not run', () => {
    delete process.env.EXPO_PUBLIC_RELAY_URL;
    expect(loadConfig().extra?.relayUrl).toBe('');
  });

  it('uses the relay URL the build sets', () => {
    process.env.EXPO_PUBLIC_RELAY_URL = 'https://sightroute-relay.example.workers.dev';
    expect(loadConfig().extra?.relayUrl).toBe('https://sightroute-relay.example.workers.dev');
  });
});

describe('app.config CarPlay flag', () => {
  const CARPLAY_PLUGIN = './plugins/withCarPlay.cjs';

  it('leaves CarPlay out unless the build asks for it, so builds sign with a profile that lacks the entitlement', () => {
    delete process.env.SIGHTROUTE_CARPLAY;
    expect(loadConfig().plugins).not.toContain(CARPLAY_PLUGIN);
    process.env.SIGHTROUTE_CARPLAY = '0';
    expect(loadConfig().plugins).not.toContain(CARPLAY_PLUGIN);
    process.env.SIGHTROUTE_CARPLAY = 'true';
    expect(loadConfig().plugins).not.toContain(CARPLAY_PLUGIN);
  });

  it('adds the CarPlay plugin with SIGHTROUTE_CARPLAY=1', () => {
    process.env.SIGHTROUTE_CARPLAY = '1';
    expect(loadConfig().plugins).toContain(CARPLAY_PLUGIN);
    // The app reads this to decide whether to start CarPlay at all.
    expect(loadConfig().extra?.carplay).toBe(true);
    delete process.env.SIGHTROUTE_CARPLAY;
    expect(loadConfig().extra?.carplay).toBe(false);
  });

  it('never declares a CarPlay entitlement in the static config', () => {
    process.env.SIGHTROUTE_CARPLAY = '1';
    expect(JSON.stringify(loadConfig().ios?.entitlements ?? {})).not.toMatch(/carplay/);
  });
});

describe('app.config splash screen', () => {
  it('matches the looks: white in light mode, Night drive navy in dark mode', () => {
    const splash = loadConfig().plugins?.find(
      (p): p is [string, Record<string, unknown>] =>
        Array.isArray(p) && p[0] === 'expo-splash-screen',
    );
    expect(splash?.[1]).toMatchObject({
      backgroundColor: '#FFFFFF',
      dark: { backgroundColor: '#0E1520' },
    });
  });
});

describe('app.config Live Activity flag', () => {
  const PLUGIN = './plugins/withLiveActivity.cjs';
  const entry = (config: ExpoConfig) =>
    (config.plugins ?? []).find((p) => Array.isArray(p) && p[0] === PLUGIN) as
      [string, { appleTeamId: string }] | undefined;

  it('leaves the Live Activity out unless the build asks for it, so builds have one target to sign', () => {
    delete process.env.SIGHTROUTE_LIVE_ACTIVITY;
    expect(entry(loadConfig())).toBeUndefined();
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '0';
    expect(entry(loadConfig())).toBeUndefined();
    process.env.SIGHTROUTE_LIVE_ACTIVITY = 'true';
    expect(entry(loadConfig())).toBeUndefined();
  });

  it('adds the Live Activity plugin with SIGHTROUTE_LIVE_ACTIVITY=1', () => {
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '1';
    delete process.env.APPLE_TEAM_ID;
    expect(entry(loadConfig())?.[1].appleTeamId).toMatch(/^[A-Z0-9]{10}$/);
    process.env.APPLE_TEAM_ID = 'FORKTEAM01';
    expect(entry(loadConfig())?.[1].appleTeamId).toBe('FORKTEAM01');
  });

  it('is independent of the CarPlay flag', () => {
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '1';
    delete process.env.SIGHTROUTE_CARPLAY;
    const plugins = loadConfig().plugins ?? [];
    expect(plugins).not.toContain('./plugins/withCarPlay.cjs');
    expect(entry(loadConfig())).toBeDefined();
  });

  it('never declares Live Activity support or an app group in the static config', () => {
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '1';
    const ios = loadConfig().ios ?? {};
    expect(JSON.stringify(ios.infoPlist ?? {})).not.toMatch(/NSSupportsLiveActivities/);
    expect(JSON.stringify(ios.entitlements ?? {})).not.toMatch(/application-groups/);
  });
});

describe('app.config Lock Screen and Apple Watch alerts', () => {
  it('adds expo-notifications for local notifications only, without the push entitlement', () => {
    const plugin = (loadConfig().plugins ?? []).find(
      (p) => Array.isArray(p) && p[0] === 'expo-notifications',
    ) as [string, { enableRemoteNotifications?: boolean }] | undefined;
    expect(plugin?.[1]).toEqual({ enableRemoteNotifications: false });
  });

  it('links expo-notifications on iOS only, so Android gets no Firebase messaging service', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require('../package.json') as {
      expo: { autolinking: { android?: { exclude?: string[] } } };
    };
    expect(pkg.expo.autolinking.android?.exclude).toContain('expo-notifications');
  });

  it('keeps the boot receiver permission out: no notification is ever scheduled for later', () => {
    expect(loadConfig().android?.blockedPermissions).toContain(
      'android.permission.RECEIVE_BOOT_COMPLETED',
    );
  });
});
