import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { CarPlayCommands, CarPlayEvents } from './CarPlay.types';

declare class CarPlayNativeModule extends NativeModule<CarPlayEvents> implements CarPlayCommands {
  getState: CarPlayCommands['getState'];
  configureMap: CarPlayCommands['configureMap'];
  setPanning: CarPlayCommands['setPanning'];
  setGuidanceColor: CarPlayCommands['setGuidanceColor'];
  setFrameClock: CarPlayCommands['setFrameClock'];
  showSearch: CarPlayCommands['showSearch'];
  setSearchResults: CarPlayCommands['setSearchResults'];
  showList: CarPlayCommands['showList'];
  popToRoot: CarPlayCommands['popToRoot'];
  showTripPreviews: CarPlayCommands['showTripPreviews'];
  hideTripPreviews: CarPlayCommands['hideTripPreviews'];
  startNavigation: CarPlayCommands['startNavigation'];
  updateGuidance: CarPlayCommands['updateGuidance'];
  pauseNavigation: CarPlayCommands['pauseNavigation'];
  finishNavigation: CarPlayCommands['finishNavigation'];
  presentNavigationAlert: CarPlayCommands['presentNavigationAlert'];
  dismissNavigationAlert: CarPlayCommands['dismissNavigationAlert'];
  presentAlert: CarPlayCommands['presentAlert'];
  dismissAlert: CarPlayCommands['dismissAlert'];
}

/**
 * The native module, or `null` where there is no CarPlay: Android, Jest, Expo Go, web, or a
 * development build made before this module was added.
 */
const CarPlayModule = requireOptionalNativeModule<CarPlayNativeModule>('SightrouteCarPlay');

export default CarPlayModule;
