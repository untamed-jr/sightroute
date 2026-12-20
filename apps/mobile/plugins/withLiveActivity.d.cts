import type { ConfigPlugin } from 'expo/config-plugins';

declare const withLiveActivity: ConfigPlugin<{ appleTeamId?: string } | undefined> & {
  addLiveActivitySupport(infoPlist: Record<string, unknown>): Record<string, unknown>;
  INFO_PLIST_KEY: string;
  TARGETS_ROOT: string;
};

export = withLiveActivity;
