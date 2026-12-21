import type { XcodeProject } from '@bacons/xcode';
import type { ConfigPlugin } from 'expo/config-plugins';

declare const withExtensionTargets: ConfigPlugin<
  { appleTeamId?: string; root?: string } | undefined
> & {
  useInfoPlistFileVersions(project: XcodeProject): XcodeProject;
};

export = withExtensionTargets;
