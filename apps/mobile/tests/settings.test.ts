import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  roadAvoidsOf,
  sanitizeSettings,
  useSettings,
} from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

async function storedState(): Promise<Record<string, unknown>> {
  const raw = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
  if (raw === null) throw new Error('nothing stored');
  return (JSON.parse(raw) as { state: Record<string, unknown> }).state;
}

describe('settings store', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettings.getState().resetAll();
  });

  it('starts with the plan defaults', () => {
    const { set: _set, resetAll: _reset, ...data } = useSettings.getState();
    expect(data).toEqual({
      units: 'imperial',
      theme: 'system',
      language: 'system',
      alertTypes: ['alpr', 'speed', 'red_light'],
      autoDriveAlerts: true,
      mapCameraTypes: ['alpr', 'speed', 'red_light'],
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
  });

  it('gives settings stored by 0.3.0 the new keys’ defaults, and keeps them once set', async () => {
    // What 0.3.0 stored: none of the keys added since.
    const { mapHeatmap: _h, alertNotifications: _n, ...old } = { ...DEFAULT_SETTINGS };
    await AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ state: { ...old, units: 'metric', onboarded: true }, version: 1 }),
    );
    await useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({
      units: 'metric',
      onboarded: true,
      mapHeatmap: false,
      alertNotifications: false,
    });

    useSettings.getState().set({ mapHeatmap: true, alertNotifications: true });
    const state = await storedState();
    useSettings.getState().resetAll();
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
    await useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({ mapHeatmap: true, alertNotifications: true });
    expect(sanitizeSettings({ mapHeatmap: 'on', alertNotifications: 1 })).toEqual({});
  });

  it('gives settings stored before automatic driving alerts the default (on), and keeps it off once set', async () => {
    const { autoDriveAlerts: _a, ...build7 } = { ...DEFAULT_SETTINGS };
    await AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ state: { ...build7, onboarded: true }, version: 1 }),
    );
    await useSettings.persist.rehydrate();
    expect(useSettings.getState().autoDriveAlerts).toBe(true);

    useSettings.getState().set({ autoDriveAlerts: false });
    const state = await storedState();
    expect(state.autoDriveAlerts).toBe(false);
    useSettings.getState().resetAll();
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
    await useSettings.persist.rehydrate();
    expect(useSettings.getState().autoDriveAlerts).toBe(false);
    expect(sanitizeSettings({ autoDriveAlerts: 'no' })).toEqual({});
  });

  it('gives settings stored by 0.3.0 the accessibility defaults', async () => {
    // Every key 0.3.0 wrote, and nothing newer.
    const v030 = {
      units: 'metric',
      theme: 'dark',
      alertTypes: ['alpr'],
      mapCameraTypes: ['alpr', 'speed'],
      alertSound: false,
      alertVoice: true,
      alertHaptics: true,
      alertDistanceMeters: 800,
      privacyRouteDefault: true,
      avoidEnforcementCameras: false,
      avoidTolls: true,
      avoidHighways: false,
      avoidFerries: false,
      keepAwake: true,
      liveActivity: true,
      onboarded: true,
      puckStyle: 'car',
      showSpeedLimit: true,
      speedingThreshold: 10,
      speedingChime: true,
    };
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ state: v030, version: 1 }));
    await useSettings.persist.rehydrate();
    const state = useSettings.getState();
    expect(state).toMatchObject({
      ...v030,
      largeGuidance: false,
      shapedCameraPins: false,
      language: 'system',
    });
  });

  it('keeps the language across a restart, and drops a language it does not know', async () => {
    useSettings.getState().set({ language: 'es' });
    const state = await storedState();
    expect(state.language).toBe('es');

    useSettings.getState().resetAll();
    expect(useSettings.getState().language).toBe('system');
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
    await useSettings.persist.rehydrate();
    expect(useSettings.getState().language).toBe('es');
    expect(sanitizeSettings({ language: 'fr' })).toEqual({});
    expect(sanitizeSettings({ language: 7 })).toEqual({});
    expect(sanitizeSettings({ language: 'en' })).toEqual({ language: 'en' });
  });

  it('keeps the accessibility options across a restart and drops bad values', async () => {
    useSettings.getState().set({ largeGuidance: true, shapedCameraPins: true });
    const state = await storedState();
    expect(state).toMatchObject({ largeGuidance: true, shapedCameraPins: true });

    useSettings.getState().resetAll();
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
    await useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({ largeGuidance: true, shapedCameraPins: true });
    expect(sanitizeSettings({ largeGuidance: 'yes', shapedCameraPins: 1 })).toEqual({});
  });

  it('persists changes to AsyncStorage under sightroute.settings.v1', async () => {
    useSettings.getState().set({ units: 'metric', alertTypes: ['alpr'], keepAwake: false });
    const state = await storedState();
    expect(state.units).toBe('metric');
    expect(state.alertTypes).toEqual(['alpr']);
    expect(state.keepAwake).toBe(false);
    expect(state).not.toHaveProperty('set');
  });

  it('keeps the Route options across a restart', async () => {
    useSettings.getState().set({ avoidTolls: true, avoidHighways: false, avoidFerries: true });
    const state = await storedState();
    expect(state).toMatchObject({ avoidTolls: true, avoidHighways: false, avoidFerries: true });

    useSettings.getState().resetAll();
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
    await useSettings.persist.rehydrate();
    expect(roadAvoidsOf(useSettings.getState())).toEqual(['tolls', 'ferries']);
    expect(sanitizeSettings({ avoidTolls: 'yes', avoidHighways: 1 })).toEqual({});
  });

  it('lists the avoided road features in a fixed order', () => {
    expect(roadAvoidsOf({ avoidTolls: false, avoidHighways: false, avoidFerries: false })).toEqual(
      [],
    );
    expect(roadAvoidsOf({ avoidTolls: true, avoidHighways: true, avoidFerries: true })).toEqual([
      'tolls',
      'highways',
      'ferries',
    ]);
  });

  it('rehydrates stored settings', async () => {
    await AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ state: { theme: 'dark', onboarded: true }, version: 1 }),
    );
    await useSettings.persist.rehydrate();
    expect(useSettings.getState().theme).toBe('dark');
    expect(useSettings.getState().onboarded).toBe(true);
    expect(useSettings.getState().units).toBe('imperial');
  });

  it('hydrates settings stored before the map had its own camera types', async () => {
    await AsyncStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        state: { alertTypes: ['speed'], units: 'metric', onboarded: true },
        version: 1,
      }),
    );
    await useSettings.persist.rehydrate();
    const state = useSettings.getState();
    expect(state.mapCameraTypes).toEqual(['alpr', 'speed', 'red_light']);
    expect(state.alertTypes).toEqual(['speed']);
    expect(state.units).toBe('metric');
    expect(state.onboarded).toBe(true);
  });

  it('keeps map camera types and alert types apart', () => {
    useSettings.getState().set({ mapCameraTypes: ['alpr'] });
    expect(useSettings.getState().alertTypes).toEqual(['alpr', 'speed', 'red_light']);
    useSettings.getState().set({ alertTypes: [] });
    expect(useSettings.getState().mapCameraTypes).toEqual(['alpr']);
    expect(sanitizeSettings({ mapCameraTypes: ['red_light', 'bogus'] })).toEqual({
      mapCameraTypes: ['red_light'],
    });
  });

  it('resetAll restores the defaults and persists them', async () => {
    useSettings.getState().set({
      units: 'metric',
      theme: 'light',
      alertTypes: [],
      mapCameraTypes: ['speed'],
      alertDistanceMeters: 800,
      onboarded: true,
    });
    useSettings.getState().resetAll();
    const { set: _set, resetAll: _reset, ...data } = useSettings.getState();
    expect(data).toEqual(DEFAULT_SETTINGS);
    expect(await storedState()).toEqual(DEFAULT_SETTINGS);
  });

  it('ignores invalid stored values', () => {
    expect(
      sanitizeSettings({ units: 'furlongs', theme: 'dark', alertTypes: ['alpr', 'bogus'], x: 1 }),
    ).toEqual({ theme: 'dark', alertTypes: ['alpr'] });
    expect(sanitizeSettings(null)).toEqual({});
  });

  it('finishes hydrating with defaults when the stored blob is corrupt', async () => {
    await jest.isolateModulesAsync(async () => {
      // The mock is CommonJS; the isolated registry hands back the bare module.
      const storage = jest.requireMock<typeof AsyncStorage>(
        '@react-native-async-storage/async-storage',
      );
      await storage.setItem(SETTINGS_STORAGE_KEY, '{not json');
      const isolated =
        jest.requireActual<typeof import('../src/state/settings')>('../src/state/settings');
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(isolated.isSettingsHydrated()).toBe(true);
      expect(isolated.useSettings.getState().onboarded).toBe(false);
      expect(isolated.useSettings.getState().units).toBe('imperial');
    });
  });
});
