import type { ConfigPlugin } from 'expo/config-plugins';

declare const withShortcuts: ConfigPlugin & {
  APP_SHORTCUTS_FILE: string;
  APP_SHORTCUTS_SOURCE: string;
};

export = withShortcuts;
