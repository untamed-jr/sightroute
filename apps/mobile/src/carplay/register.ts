import { AppRegistry } from 'react-native';

import { CARPLAY_SURFACE, CarPlayModule } from '../../modules/carplay';
import { startCameraData } from '../data/useCameraIndex';
// Registers the trip location task. The phone's root layout does this too, but when the car
// launches the app the phone's screens never load.
import '../nav/locationTask';
import { CarPlayRoot } from './CarPlayRoot';
import { createCarPlayController, defaultCarPlayDeps, type CarPlayNative } from './controller';

/**
 * Sets CarPlay up when the JavaScript bundle loads, before any screen: the car can start the app
 * with the phone locked, and then only this runs. Does nothing where there is no CarPlay
 * (Android, or an iOS build made without the CarPlay flag).
 */
export function registerCarPlay(): void {
  if (!CarPlayModule) return;
  AppRegistry.registerComponent(CARPLAY_SURFACE, () => CarPlayRoot);
  void startCameraData();
  createCarPlayController({
    ...defaultCarPlayDeps,
    native: CarPlayModule as unknown as CarPlayNative,
  }).start();
}
