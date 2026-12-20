import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withInfoPlist, type ConfigPlugin } from 'expo/config-plugins';
import rootPackage from '../../package.json';

// No default: the relay's hostname depends on the Cloudflare account it is deployed to, and a
// guessed one would send searches and route endpoints to whoever owns that name. Without a URL
// the app has no search or routing and says so; the map and alerts still work.
const RELAY_URL = process.env.EXPO_PUBLIC_RELAY_URL ?? '';
const DATA_BASE_URL =
  process.env.EXPO_PUBLIC_DATA_BASE_URL ?? 'https://untamed-jr.github.io/sightroute/data';

/**
 * expo-task-manager always adds the `fetch` background mode. Sightroute runs no background
 * fetch, and App Review asks about background modes an app declares but doesn't use.
 */
const withoutBackgroundFetch: ConfigPlugin = (cfg) =>
  withInfoPlist(cfg, (mod) => {
    const modes = mod.modResults.UIBackgroundModes;
    if (Array.isArray(modes)) {
      mod.modResults.UIBackgroundModes = modes.filter((m) => m !== 'fetch');
    }
    return mod;
  });

/**
 * CarPlay is built in only when `SIGHTROUTE_CARPLAY=1`. The flag adds Apple's CarPlay navigation
 * entitlement, and a build that carries it fails to sign unless the provisioning profile has the
 * entitlement too. Off by default until that profile is regenerated (docs/carplay.md).
 */
const CARPLAY_ENABLED = process.env.SIGHTROUTE_CARPLAY === '1';

/**
 * The trip's Live Activity (Lock Screen and Dynamic Island) is built in only when
 * `SIGHTROUTE_LIVE_ACTIVITY=1`. The flag adds a widget extension, a second bundle
 * (`app.sightroute.LiveActivity`) that fails to sign until EAS has a provisioning profile for
 * it. Off by default until that profile exists (docs/live-activity.md).
 */
const LIVE_ACTIVITY_ENABLED = process.env.SIGHTROUTE_LIVE_ACTIVITY === '1';
// The Apple team the app and its extension are signed for (also in eas.json; not a secret).
// APPLE_TEAM_ID overrides it for a fork that builds under its own Apple account.
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID || '33T57SC7TM';

// The project on expo.dev, owned by the sightroute organization. EAS_PROJECT_ID overrides it
// for a fork that builds under its own Expo account.
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID || '00832563-e4f9-4717-92fe-c7fba3a1d3c6';

export default ({ config }: ConfigContext): ExpoConfig =>
  withoutBackgroundFetch({
    ...config,
    name: 'Sightroute',
    slug: 'sightroute',
    // The Expo organization that owns the project on expo.dev.
    owner: 'sightroute',
    scheme: 'sightroute',
    // Store version strings must be plain numbers: 1.0.0-rc.2 ships as 1.0.0 (build number differs).
    version: rootPackage.version.split('-')[0],
    orientation: 'default',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: 'app.sightroute',
      supportsTablet: false,
      config: { usesNonExemptEncryption: false },
      infoPlist: {
        NSLocationWhenInUseUsageDescription:
          'Sightroute uses your location to show cameras near you, warn you as you approach them, and guide you along your route. Your location never leaves your phone for alerts.',
        UIBackgroundModes: ['location', 'audio'],
      },
    },
    android: {
      package: 'app.sightroute',
      adaptiveIcon: {
        backgroundColor: '#0E1520',
        foregroundImage: './assets/android-icon-foreground.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      permissions: [
        'ACCESS_FINE_LOCATION',
        'ACCESS_COARSE_LOCATION',
        'FOREGROUND_SERVICE',
        'FOREGROUND_SERVICE_LOCATION',
        'POST_NOTIFICATIONS',
      ],
      blockedPermissions: [
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        'android.permission.RECORD_AUDIO',
        'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        // expo-notifications declares it to re-schedule notifications after a restart. Camera
        // alerts are posted at once, never scheduled for later.
        'android.permission.RECEIVE_BOOT_COMPLETED',
      ],
    },
    web: { favicon: './assets/favicon.png' },
    plugins: [
      'expo-router',
      [
        'expo-audio',
        {
          // Alerts only play short chimes: no microphone, and no media-playback service (the trip's
          // location foreground service keeps the app running). iOS audio mode is set in infoPlist.
          microphonePermission: false,
          recordAudioAndroid: false,
          enableBackgroundPlayback: false,
        },
      ],
      'expo-localization',
      'expo-asset',
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          // The looks' backgrounds: Daylight white, Night drive navy.
          backgroundColor: '#FFFFFF',
          dark: { backgroundColor: '#0E1520' },
        },
      ],
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Sightroute uses your location to show cameras near you, warn you as you approach them, and guide you along your route. Your location never leaves your phone for alerts.',
          // "When In Use" only: keep the Always, motion and temporary full-accuracy strings out
          // of Info.plist, since the app never asks for them.
          locationAlwaysAndWhenInUsePermission: false,
          locationAlwaysPermission: false,
          motionUsagePermission: false,
          locationFullAccuracyPermission: false,
          isIosBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
          isAndroidBackgroundLocationEnabled: false,
        },
      ],
      '@maplibre/maplibre-react-native',
      // Camera alerts as local notifications on the Lock Screen and Apple Watch. Local only: no
      // push, so no APNs entitlement (and no remote registration).
      ['expo-notifications', { enableRemoteNotifications: false }],
      ['expo-build-properties', { ios: { deploymentTarget: '16.4' } }],
      // Entitlement, CarPlay scene and scene delegate, all or nothing.
      ...(CARPLAY_ENABLED ? ['./plugins/withCarPlay.cjs'] : []),
      // NSSupportsLiveActivities and the widget extension target, both or neither.
      ...(LIVE_ACTIVITY_ENABLED
        ? [['./plugins/withLiveActivity.cjs', { appleTeamId: APPLE_TEAM_ID }] as [string, object]]
        : []),
    ],
    experiments: { typedRoutes: true },
    extra: {
      // The Sightroute project on expo.dev (not a secret). EAS builds fail without it.
      eas: { projectId: EAS_PROJECT_ID },
      relayUrl: RELAY_URL,
      dataBaseUrl: DATA_BASE_URL,
      relayToken: process.env.EXPO_PUBLIC_RELAY_TOKEN ?? 'dev',
      // Read by src/carplay/register.ts: the native module links into every iOS build.
      carplay: CARPLAY_ENABLED,
    },
  });
