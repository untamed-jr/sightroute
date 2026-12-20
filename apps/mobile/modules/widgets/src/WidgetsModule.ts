import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { WidgetsCommands } from './Widgets.types';

declare class WidgetsNativeModule extends NativeModule implements WidgetsCommands {
  isSupported: WidgetsCommands['isSupported'];
  writeSnapshot: WidgetsCommands['writeSnapshot'];
}

/**
 * The native module, or `null` where there are no widgets: Android, Jest, Expo Go, web, or a
 * development build made before this module was added.
 */
const WidgetsModule = requireOptionalNativeModule<WidgetsNativeModule>('SightrouteWidgets');

export default WidgetsModule;
