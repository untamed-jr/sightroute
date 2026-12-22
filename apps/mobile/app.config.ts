import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withInfoPlist, type ConfigPlugin } from 'expo/config-plugins';

/** The version TestFlight and the App Store show. Fixed at 1.0.0 until launch. */
export const APP_STORE_VERSION = '1.0.0';

// No default: the relay's hostname depends on the Cloudflare account it is deployed to, and a
// guessed one would send searches and route endpoints to whoever owns that name. Without a URL
// the app has no search or routing and says so; the map and alerts still work.
const RELAY_URL = process.env.EXPO_PUBLIC_RELAY_URL ?? '';
const DATA_BASE_URL = process.env.EXPO_PUBLIC_DATA_BASE_URL ?? 'https://sightroute.app/data';

// The location permission prompt. The Spanish one is in locales/es.json.
const LOCATION_PURPOSE =
  'Sightroute uses your location to show cameras near you, alert you and guide your trip. Alerts are worked out on your iPhone. For routes, nearby places and speed limits, your location or recent positions are sent through our relay to our routing and search providers. We don’t store them permanently or sell them.';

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
 * entitlement too. The production profile has it: build 1.0.0 (7) was made with the flag and
 * accepted by App Store Connect on 2026-12-21. Still off by default, for profiles without it
 * (docs/carplay.md).
 */
const CARPLAY_ENABLED = process.env.SIGHTROUTE_CARPLAY === '1';

/**
 * The trip's Live Activity (Lock Screen and Dynamic Island) is built in only when
 * `SIGHTROUTE_LIVE_ACTIVITY=1`. The flag adds a widget extension, a second bundle
 * (`app.sightroute.LiveActivity`) that fails to sign until EAS has a provisioning profile for
 * it. Off by default until that profile exists (docs/live-activity.md).
 */
const LIVE_ACTIVITY_ENABLED = process.env.SIGHTROUTE_LIVE_ACTIVITY === '1';

/**
 * Siri and Shortcuts ("Privacy route home with Sightroute") are built in only when
 * `SIGHTROUTE_SHORTCUTS=1`. The flag compiles the App Intents into the app target. It adds no
 * entitlement and no target, so signing does not change; it is off by default because the Swift
 * has not run on a device yet (docs/shortcuts-and-widgets.md).
 */
const SHORTCUTS_ENABLED = process.env.SIGHTROUTE_SHORTCUTS === '1';

/**
 * The Home Screen and Lock Screen widgets are built in only when `SIGHTROUTE_WIDGETS=1`. The
 * flag adds an App Group to the app, which needs a regenerated provisioning profile, and a
 * widget extension, a second bundle (`app.sightroute.Widgets`) that needs a profile of its own.
 * Off by default until both exist (docs/shortcuts-and-widgets.md).
 */
const WIDGETS_ENABLED = process.env.SIGHTROUTE_WIDGETS === '1';

// The Apple team the app and its extensions are signed for (also in eas.json; not a secret).
// APPLE_TEAM_ID overrides it for a fork that builds under its own Apple account.
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID || '33T57SC7TM';

/**
 * The folder the build's widget extension is generated from, if it has one. A build has at most
 * one (plugins/withExtensionTargets.cjs): the widgets' extension, which also draws the Live
 * Activity, or else the Live Activity's own. The same paths as `TARGETS_ROOT` in
 * `plugins/withWidgets.cjs` and `plugins/withLiveActivity.cjs` (a test checks).
 */
const EXTENSION_TARGETS_ROOT = WIDGETS_ENABLED
  ? './modules/widgets/targets'
  : LIVE_ACTIVITY_ENABLED
    ? './modules/live-activity/targets'
    : null;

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
    // The store version stays 1.0.0 for the whole TestFlight phase: each update is a new build
    // of 1.0.0 (EAS raises the build number). Semantic versioning starts after the App Store launch.
    version: APP_STORE_VERSION,
    orientation: 'default',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: 'app.sightroute',
      supportsTablet: false,
      config: { usesNonExemptEncryption: false },
      infoPlist: {
        NSLocationWhenInUseUsageDescription: LOCATION_PURPOSE,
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
    // The Spanish text of the permission prompt (Info.plist's InfoPlist.strings for es). The
    // English one stays in `ios.infoPlist` and in the expo-location plugin below.
    locales: { es: './locales/es.json' },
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
      // English and Spanish: tells iOS (CFBundleLocalizations) and Android which languages the app
      // is translated into, so the phone's per-app language setting offers both.
      ['expo-localization', { supportedLocales: ['en', 'es'] }],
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
          locationWhenInUsePermission: LOCATION_PURPOSE,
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
      // NSSupportsLiveActivities, which lets the app start the activity.
      ...(LIVE_ACTIVITY_ENABLED ? ['./plugins/withLiveActivity.cjs'] : []),
      // The App Intents, compiled into the app target. No entitlement.
      ...(SHORTCUTS_ENABLED ? ['./plugins/withShortcuts.cjs'] : []),
      // The App Group on the app, which the widgets read their snapshot from.
      ...(WIDGETS_ENABLED ? ['./plugins/withWidgets.cjs'] : []),
      // The widget extension target that goes with either of the two above. Not applied at all
      // without them, so a build without those flags has one target, as before.
      ...(EXTENSION_TARGETS_ROOT
        ? [
            [
              './plugins/withExtensionTargets.cjs',
              { appleTeamId: APPLE_TEAM_ID, root: EXTENSION_TARGETS_ROOT },
            ] as [string, object],
          ]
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
      // Read by src/shortcuts/useShortcutLinks.ts and src/widgets/sync.ts, for the same reason.
      shortcuts: SHORTCUTS_ENABLED,
      widgets: WIDGETS_ENABLED,
    },
  });
