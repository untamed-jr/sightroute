import { NativeModule, requireOptionalNativeModule } from 'expo';

type ShortcutsEvents = {
  /** Siri or the Shortcuts app left a link: read it with `consumePendingLink`. */
  onLink(): void;
};

declare class ShortcutsNativeModule extends NativeModule<ShortcutsEvents> {
  /** The link an App Intent left for the app, once. Null when there is none. */
  consumePendingLink(): string | null;
}

/**
 * The native module, or `null` where there are no App Intents: Android, Jest, Expo Go, web, or a
 * development build made before this module was added.
 */
const ShortcutsModule = requireOptionalNativeModule<ShortcutsNativeModule>('SightrouteShortcuts');

export default ShortcutsModule;
