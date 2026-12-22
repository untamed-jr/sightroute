import Constants from 'expo-constants';
import { loadAsync } from 'expo-font';
import { AppRegistry } from 'react-native';

import { CARPLAY_SURFACE, CarPlayModule } from '../../modules/carplay';
import { startCameraData } from '../data/useCameraIndex';
// Registers the trip location task. The phone's root layout does this too, but when the car
// launches the app the phone's screens never load.
import '../nav/locationTask';
import { FONT_SOURCES } from '../theme/fonts';
import { CarPlayRoot } from './CarPlayRoot';
import { createCarPlayController, defaultCarPlayDeps, type CarPlayNative } from './controller';

/**
 * Whether this build was made with `SIGHTROUTE_CARPLAY=1` (app.config.ts puts it in `extra`).
 * The native module is linked into every iOS build, so its presence alone doesn't say.
 */
function carPlayBuilt(): boolean {
  const extra: unknown = Constants.expoConfig?.extra;
  return (
    typeof extra === 'object' && extra !== null && (extra as { carplay?: unknown }).carplay === true
  );
}

/**
 * Sets CarPlay up when the JavaScript bundle loads, before any screen: the car can start the app
 * with the phone locked, and then only this runs. Does nothing where there is no CarPlay
 * (Android, or an iOS build made without the CarPlay flag).
 */
export function registerCarPlay(): void {
  if (!CarPlayModule || !carPlayBuilt()) return;
  AppRegistry.registerComponent(CARPLAY_SURFACE, () => CarPlayRoot);
  void startCameraData();
  // For the speed limit sign: the phone's root layout loads them too, but may never run.
  loadAsync(FONT_SOURCES).catch(() => undefined);
  createCarPlayController({
    ...defaultCarPlayDeps,
    native: CarPlayModule as unknown as CarPlayNative,
  }).start();
}
