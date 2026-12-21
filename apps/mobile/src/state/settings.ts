import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CAMERA_TYPES,
  SPEEDING_THRESHOLDS,
  type CameraType,
  type RoadAvoid,
  type SpeedingThreshold,
  type Units,
} from '@sightroute/core';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import {
  isLanguagePreference,
  setLanguagePreference,
  type LanguagePreference,
} from '../i18n/language';

export type ThemePreference = 'system' | 'light' | 'dark';

/** The driver's marker on the trip maps. `dot` is the original dot and halo. */
export const PUCK_STYLES = ['dot', 'arrow', 'car', 'sports', 'pickup', 'motorbike'] as const;
export type PuckStyle = (typeof PUCK_STYLES)[number];

export interface SettingsData {
  units: Units;
  theme: ThemePreference;
  /**
   * The app's language: `system` follows the phone (Spanish if the phone is, English otherwise),
   * or English / Spanish always. Added after 0.3.0, so older stored settings start at `system`.
   */
  language: LanguagePreference;
  /** Camera types that alert. Set in Settings; alerts read only this. */
  alertTypes: CameraType[];
  /**
   * Drive mode (camera alerts and the speed limit sign) starts on its own when the phone moves at
   * driving speed with the map open, and ends once parked. Added after 1.0 build 7, which had a
   * Drive button instead; older stored settings start at the default (on).
   */
  autoDriveAlerts: boolean;
  /** Camera types drawn on the maps and listed nearby. Set in Map layers; never affects alerts. */
  mapCameraTypes: CameraType[];
  alertSound: boolean;
  alertVoice: boolean;
  alertHaptics: boolean;
  alertDistanceMeters: number;
  privacyRouteDefault: boolean;
  avoidEnforcementCameras: boolean;
  /** Route options: steer every route (Privacy route and reroutes included) off these roads. */
  avoidTolls: boolean;
  avoidHighways: boolean;
  avoidFerries: boolean;
  keepAwake: boolean;
  /** iOS: show the trip on the Lock Screen and in the Dynamic Island (a Live Activity). */
  liveActivity: boolean;
  onboarded: boolean;
  /** Driver marker on the trip maps. */
  puckStyle: PuckStyle;
  /** Show the speed limit sign while navigating (asks the relay for speed limits). */
  showSpeedLimit: boolean;
  /** "Warn when over the limit by", stored in mph (0, 5, 10); metric shows 0, 8, 16 km/h. */
  speedingThreshold: SpeedingThreshold;
  /** Chime once when going over the limit by the threshold. */
  speedingChime: boolean;
  /**
   * Offline speed limits: download the speed-limit pack of the state you're in (and of a state
   * you're near or routed into) on its own.
   */
  speedLimitPacksAuto: boolean;
  /** Offline speed limits: download packs on their own only on Wi-Fi (or Ethernet). */
  speedLimitPacksWifiOnly: boolean;
  /** Map layers: a camera-density heat map when zoomed out. */
  mapHeatmap: boolean;
  /**
   * iOS: post each camera alert as a local notification while the app is in the background or
   * the phone is locked, which a paired Apple Watch mirrors. Off until the driver turns it on
   * (and allows notifications).
   */
  alertNotifications: boolean;
  /**
   * Accessibility: much larger turn banner, camera alert, speed readout and trip bar while
   * navigating, on top of the system text size.
   */
  largeGuidance: boolean;
  /**
   * Accessibility: each camera type gets its own pin outline (plate reader rounded square, speed
   * circle, red-light diamond) as well as its color, on the map and in lists and alerts.
   */
  shapedCameraPins: boolean;
}

export interface SettingsState extends SettingsData {
  set: (partial: Partial<SettingsData>) => void;
  resetAll: () => void;
}

export const SETTINGS_STORAGE_KEY = 'sightroute.settings.v1';

/** Alert distances offered in Settings, in meters. */
export const ALERT_DISTANCE_OPTIONS = [300, 500, 800] as const;

export const DEFAULT_SETTINGS: Readonly<SettingsData> = Object.freeze({
  units: 'imperial',
  theme: 'system',
  language: 'system',
  alertTypes: [...CAMERA_TYPES],
  autoDriveAlerts: true,
  mapCameraTypes: [...CAMERA_TYPES],
  alertSound: true,
  alertVoice: true,
  alertHaptics: true,
  alertDistanceMeters: 500,
  privacyRouteDefault: true,
  avoidEnforcementCameras: false,
  avoidTolls: false,
  avoidHighways: false,
  avoidFerries: false,
  keepAwake: true,
  liveActivity: true,
  onboarded: false,
  puckStyle: 'dot',
  showSpeedLimit: true,
  speedingThreshold: 5,
  speedingChime: false,
  speedLimitPacksAuto: true,
  speedLimitPacksWifiOnly: true,
  mapHeatmap: false,
  alertNotifications: false,
  largeGuidance: false,
  shapedCameraPins: false,
});

function freshDefaults(): SettingsData {
  return {
    ...DEFAULT_SETTINGS,
    alertTypes: [...DEFAULT_SETTINGS.alertTypes],
    mapCameraTypes: [...DEFAULT_SETTINGS.mapCameraTypes],
  };
}

function pickData(state: SettingsState): SettingsData {
  const { set: _set, resetAll: _resetAll, ...data } = state;
  return data;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Keeps only stored values with a known key and the right type, so a corrupt or
 * older stored blob can never put the app in an invalid state.
 */
export function sanitizeSettings(stored: unknown): Partial<SettingsData> {
  if (!isRecord(stored)) return {};
  const out: Partial<SettingsData> = {};
  const s = stored;
  if (s.units === 'imperial' || s.units === 'metric') out.units = s.units;
  if (s.theme === 'system' || s.theme === 'light' || s.theme === 'dark') out.theme = s.theme;
  if (isLanguagePreference(s.language)) out.language = s.language;
  for (const key of ['alertTypes', 'mapCameraTypes'] as const) {
    const v = s[key];
    // Missing (settings stored by an older version) keeps the default.
    if (Array.isArray(v)) out[key] = CAMERA_TYPES.filter((t) => (v as unknown[]).includes(t));
  }
  if (typeof s.alertDistanceMeters === 'number' && Number.isFinite(s.alertDistanceMeters)) {
    out.alertDistanceMeters = s.alertDistanceMeters;
  }
  const booleans = [
    'autoDriveAlerts',
    'alertSound',
    'alertVoice',
    'alertHaptics',
    'privacyRouteDefault',
    'avoidEnforcementCameras',
    'avoidTolls',
    'avoidHighways',
    'avoidFerries',
    'keepAwake',
    'liveActivity',
    'onboarded',
    'mapHeatmap',
    'alertNotifications',
    'largeGuidance',
    'shapedCameraPins',
    'speedLimitPacksAuto',
    'speedLimitPacksWifiOnly',
  ] as const;
  for (const key of booleans) {
    const v = s[key];
    if (typeof v === 'boolean') out[key] = v;
  }
  // Driving extras: the driver marker and the speed limit sign.
  if (PUCK_STYLES.includes(s.puckStyle as PuckStyle)) out.puckStyle = s.puckStyle as PuckStyle;
  if (SPEEDING_THRESHOLDS.includes(s.speedingThreshold as SpeedingThreshold)) {
    out.speedingThreshold = s.speedingThreshold as SpeedingThreshold;
  }
  if (typeof s.showSpeedLimit === 'boolean') out.showSpeedLimit = s.showSpeedLimit;
  if (typeof s.speedingChime === 'boolean') out.speedingChime = s.speedingChime;
  return out;
}

/** The road features the Route options settings avoid, in a fixed order. */
export function roadAvoidsOf(
  settings: Pick<SettingsData, 'avoidTolls' | 'avoidHighways' | 'avoidFerries'>,
): RoadAvoid[] {
  const avoid: RoadAvoid[] = [];
  if (settings.avoidTolls) avoid.push('tolls');
  if (settings.avoidHighways) avoid.push('highways');
  if (settings.avoidFerries) avoid.push('ferries');
  return avoid;
}

/**
 * Whether the first read of stored settings has finished, successfully or not.
 * zustand's own `hasHydrated()` stays false if storage throws, which would leave
 * the app stuck behind the splash screen, so this is tracked separately.
 */
const useHydrationStatus = create<{ settled: boolean }>(() => ({ settled: false }));

export const useSettings = create<SettingsState>()(
  persist(
    (setState) => ({
      ...freshDefaults(),
      set: (partial) => setState(partial),
      resetAll: () => setState(freshDefaults()),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: pickData,
      // Defaults first, so keys added after a stored blob was written (0.3.0 had no
      // largeGuidance, shapedCameraPins or language) start at their defaults. Never bump `version` without
      // a `migrate`: zustand would drop the stored settings.
      merge: (persisted, current) => ({
        ...freshDefaults(),
        ...current,
        ...sanitizeSettings(persisted),
      }),
      onRehydrateStorage: () => () => useHydrationStatus.setState({ settled: true }),
    },
  ),
);

// The language in use follows this setting from the moment it is read (and every time it changes).
useSettings.subscribe((state, previous) => {
  if (state.language !== previous.language) setLanguagePreference(state.language);
});
setLanguagePreference(useSettings.getState().language);

/**
 * True once stored settings have been read (or reading failed and defaults are in use).
 * Render nothing route-dependent before that.
 */
export function useSettingsHydrated(): boolean {
  return useHydrationStatus((s) => s.settled);
}

/** Non-hook form of `useSettingsHydrated`. */
export function isSettingsHydrated(): boolean {
  return useHydrationStatus.getState().settled;
}

/** Resolves once stored settings have been read; for code that starts outside React. */
export function whenSettingsHydrated(): Promise<void> {
  if (isSettingsHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useHydrationStatus.subscribe((s) => {
      if (!s.settled) return;
      unsubscribe();
      resolve();
    });
  });
}
