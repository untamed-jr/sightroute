import type { ConfigPlugin } from 'expo/config-plugins';

declare const withWidgets: ConfigPlugin & {
  addAppGroup(entitlements: Record<string, unknown>): Record<string, unknown>;
  addAppGroupKey(infoPlist: Record<string, unknown>): Record<string, unknown>;
  APP_GROUP: string;
  APP_GROUPS_ENTITLEMENT: string;
  INFO_PLIST_KEY: string;
  TARGETS_ROOT: string;
};

export = withWidgets;
