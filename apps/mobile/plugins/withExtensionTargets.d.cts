import type { ConfigPlugin } from 'expo/config-plugins';

declare const withExtensionTargets: ConfigPlugin<
  { appleTeamId?: string; root?: string } | undefined
>;

export = withExtensionTargets;
