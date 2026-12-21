import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ExpoConfig } from 'expo/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import withLiveActivity from '../plugins/withLiveActivity.cjs';
import withWidgets from '../plugins/withWidgets.cjs';

const ENV_KEYS = [
  'EXPO_PUBLIC_RELAY_URL',
  'EXPO_PUBLIC_RELAY_TOKEN',
  'SIGHTROUTE_CARPLAY',
  'SIGHTROUTE_LIVE_ACTIVITY',
  'SIGHTROUTE_SHORTCUTS',
  'SIGHTROUTE_WIDGETS',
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

const TARGETS_PLUGIN = './plugins/withExtensionTargets.cjs';
/** The plugin that generates the widget extension target, with what it was given. */
const targetsEntry = (config: ExpoConfig) =>
  (config.plugins ?? []).find((p) => Array.isArray(p) && p[0] === TARGETS_PLUGIN) as
    [string, { appleTeamId: string; root: string }] | undefined;

describe('app.config Live Activity flag', () => {
  const PLUGIN = './plugins/withLiveActivity.cjs';

  it('leaves the Live Activity out unless the build asks for it, so builds have one target to sign', () => {
    for (const value of [undefined, '0', 'true']) {
      if (value === undefined) delete process.env.SIGHTROUTE_LIVE_ACTIVITY;
      else process.env.SIGHTROUTE_LIVE_ACTIVITY = value;
      expect(loadConfig().plugins).not.toContain(PLUGIN);
      expect(targetsEntry(loadConfig())).toBeUndefined();
    }
  });

  it('adds the Live Activity plugin and its extension target with SIGHTROUTE_LIVE_ACTIVITY=1', () => {
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '1';
    delete process.env.SIGHTROUTE_WIDGETS;
    delete process.env.APPLE_TEAM_ID;
    expect(loadConfig().plugins).toContain(PLUGIN);
    expect(targetsEntry(loadConfig())?.[1].root).toBe(withLiveActivity.TARGETS_ROOT);
    expect(targetsEntry(loadConfig())?.[1].appleTeamId).toMatch(/^[A-Z0-9]{10}$/);
    process.env.APPLE_TEAM_ID = 'FORKTEAM01';
    expect(targetsEntry(loadConfig())?.[1].appleTeamId).toBe('FORKTEAM01');
  });

  it('is independent of the CarPlay flag', () => {
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '1';
    delete process.env.SIGHTROUTE_CARPLAY;
    const plugins = loadConfig().plugins ?? [];
    expect(plugins).not.toContain('./plugins/withCarPlay.cjs');
    expect(plugins).toContain(PLUGIN);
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

describe('app.config Shortcuts flag', () => {
  const PLUGIN = './plugins/withShortcuts.cjs';

  it('leaves Siri and Shortcuts out unless the build asks for them', () => {
    for (const value of [undefined, '0', 'true']) {
      if (value === undefined) delete process.env.SIGHTROUTE_SHORTCUTS;
      else process.env.SIGHTROUTE_SHORTCUTS = value;
      expect(loadConfig().plugins).not.toContain(PLUGIN);
      expect(loadConfig().extra?.shortcuts).toBe(false);
    }
  });

  it('adds the App Intents with SIGHTROUTE_SHORTCUTS=1, and no extension target', () => {
    process.env.SIGHTROUTE_SHORTCUTS = '1';
    expect(loadConfig().plugins).toContain(PLUGIN);
    // The app reads this to decide whether to listen for a link from an intent.
    expect(loadConfig().extra?.shortcuts).toBe(true);
    expect(targetsEntry(loadConfig())).toBeUndefined();
    expect(loadConfig().plugins).not.toContain('./plugins/withWidgets.cjs');
  });
});

describe('app.config widgets flag', () => {
  const PLUGIN = './plugins/withWidgets.cjs';

  it('leaves the widgets out unless the build asks for them, so today’s profiles still sign the app', () => {
    for (const value of [undefined, '0', 'true']) {
      if (value === undefined) delete process.env.SIGHTROUTE_WIDGETS;
      else process.env.SIGHTROUTE_WIDGETS = value;
      expect(loadConfig().plugins).not.toContain(PLUGIN);
      expect(targetsEntry(loadConfig())).toBeUndefined();
      expect(loadConfig().extra?.widgets).toBe(false);
    }
  });

  it('adds the App Group plugin and the widget extension target with SIGHTROUTE_WIDGETS=1', () => {
    process.env.SIGHTROUTE_WIDGETS = '1';
    delete process.env.APPLE_TEAM_ID;
    expect(loadConfig().plugins).toContain(PLUGIN);
    expect(targetsEntry(loadConfig())?.[1].root).toBe(withWidgets.TARGETS_ROOT);
    expect(targetsEntry(loadConfig())?.[1].appleTeamId).toMatch(/^[A-Z0-9]{10}$/);
    // The app reads this to decide whether to write the widgets' snapshot.
    expect(loadConfig().extra?.widgets).toBe(true);
    expect(loadConfig().plugins).not.toContain('./plugins/withShortcuts.cjs');
  });

  it('builds one extension, the widgets’, when the Live Activity is on too', () => {
    process.env.SIGHTROUTE_WIDGETS = '1';
    process.env.SIGHTROUTE_LIVE_ACTIVITY = '1';
    const config = loadConfig();
    expect(config.plugins).toContain('./plugins/withLiveActivity.cjs');
    expect(config.plugins).toContain(PLUGIN);
    const targets = (config.plugins ?? []).filter(
      (p) => Array.isArray(p) && p[0] === TARGETS_PLUGIN,
    );
    expect(targets).toHaveLength(1);
    expect(targetsEntry(config)?.[1].root).toBe(withWidgets.TARGETS_ROOT);
  });

  it('never declares the App Group in the static config', () => {
    process.env.SIGHTROUTE_WIDGETS = '1';
    const ios = loadConfig().ios ?? {};
    expect(JSON.stringify(ios.entitlements ?? {})).not.toMatch(/application-groups/);
    expect(JSON.stringify(ios.infoPlist ?? {})).not.toMatch(/SightrouteAppGroup/);
  });
});

describe('app.config with every new flag off', () => {
  it('has exactly the plugins it had before Shortcuts and widgets existed', () => {
    for (const key of ENV_KEYS) delete process.env[key];
    const names = (loadConfig().plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
    expect(names).toEqual([
      'expo-router',
      'expo-audio',
      'expo-localization',
      'expo-asset',
      'expo-splash-screen',
      'expo-location',
      '@maplibre/maplibre-react-native',
      // Local notifications for the opt-in Lock Screen and Apple Watch alerts; no entitlement.
      'expo-notifications',
      'expo-build-properties',
    ]);
  });
});

describe('app.config in Spanish', () => {
  it('translates the location prompt and says the app is in English and Spanish', () => {
    const config = loadConfig();
    expect(config.locales).toEqual({ es: './locales/es.json' });
    const es = JSON.parse(
      readFileSync(join(__dirname, '..', 'locales', 'es.json'), 'utf8'),
    ) as Record<string, string>;
    expect(Object.keys(es)).toEqual(['NSLocationWhenInUseUsageDescription']);
    expect(es.NSLocationWhenInUseUsageDescription).toMatch(/Sightroute/);
    // The English prompt is unchanged.
    expect(config.ios?.infoPlist?.NSLocationWhenInUseUsageDescription).toMatch(
      /^Sightroute uses your location/,
    );
    // Complete about every use (App Review 5.1.1), including the live speed limit.
    expect(config.ios?.infoPlist?.NSLocationWhenInUseUsageDescription).toMatch(/speed limit/);
    expect(es.NSLocationWhenInUseUsageDescription).toMatch(/límites? de velocidad/);
    const localization = (config.plugins ?? []).find(
      (p) => Array.isArray(p) && p[0] === 'expo-localization',
    ) as [string, { supportedLocales: string[] }] | undefined;
    expect(localization?.[1].supportedLocales).toEqual(['en', 'es']);
  });
});

describe('store version', () => {
  it('stays 1.0.0 for every TestFlight build, whatever the repo version is', () => {
    expect(loadConfig().version).toBe('1.0.0');
  });
});
