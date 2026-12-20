import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { LiveActivityCommands } from './LiveActivity.types';

declare class LiveActivityNativeModule extends NativeModule implements LiveActivityCommands {
  isSupported: LiveActivityCommands['isSupported'];
  isEnabled: LiveActivityCommands['isEnabled'];
  start: LiveActivityCommands['start'];
  update: LiveActivityCommands['update'];
  end: LiveActivityCommands['end'];
}

/**
 * The native module, or `null` where there are no Live Activities: Android, Jest, Expo Go, web,
 * or a development build made before this module was added.
 */
const LiveActivityModule =
  requireOptionalNativeModule<LiveActivityNativeModule>('SightrouteLiveActivity');

export default LiveActivityModule;
