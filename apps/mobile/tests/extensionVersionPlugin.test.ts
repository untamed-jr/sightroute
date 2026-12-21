import { describe, expect, it } from '@jest/globals';
import { XcodeProject, PBXNativeTarget } from '@bacons/xcode';
import plist from '@expo/plist';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { APP_STORE_VERSION } from '../app.config';
import withExtensionTargets from '../plugins/withExtensionTargets.cjs';

const APP = join(__dirname, '..');
// `expo prebuild -p ios` with SIGHTROUTE_WIDGETS=1, before this fix: what @bacons/apple-targets
// generates for the `Widgets` extension.
const FIXTURE = join(__dirname, 'fixtures', 'widgets-prebuild.pbxproj');
const TARGET_FOLDERS = [
  join(APP, 'modules', 'widgets', 'targets', 'Widgets'),
  join(APP, 'modules', 'live-activity', 'targets', 'LiveActivity'),
];
const { useInfoPlistFileVersions } = withExtensionTargets;

function targets(project: XcodeProject): PBXNativeTarget[] {
  return project.rootObject.props.targets.filter((t): t is PBXNativeTarget =>
    PBXNativeTarget.is(t),
  );
}

function settings(target: PBXNativeTarget): Record<string, unknown>[] {
  return target.props.buildConfigurationList.props.buildConfigurations.map(
    (c) => c.props.buildSettings as unknown as Record<string, unknown>,
  );
}

function byProductType(project: XcodeProject, type: string): PBXNativeTarget {
  const found = targets(project).find((t) => t.props.productType === type);
  if (!found) throw new Error(`no ${type} target`);
  return found;
}

const APP_TYPE = 'com.apple.product-type.application';
const EXTENSION_TYPE = 'com.apple.product-type.app-extension';

describe('extension build number', () => {
  // The bug: Xcode builds the extension's Info.plist from build settings
  // (GENERATE_INFOPLIST_FILE = YES), so CFBundleVersion comes from CURRENT_PROJECT_VERSION, fixed
  // at 1 at prebuild. EAS writes the build number into each signed target's Info.plist file after
  // prebuild ("Updating versions in .../Widgets/Info.plist" in the build log), and the generated
  // value won: the app said 6, the extension 1.
  it('starts from the generated Info.plist the warning came from', () => {
    const project = XcodeProject.open(FIXTURE);
    for (const s of settings(byProductType(project, EXTENSION_TYPE))) {
      expect(s.GENERATE_INFOPLIST_FILE).toBe('YES');
      expect(String(s.CURRENT_PROJECT_VERSION)).toBe('1');
    }
  });

  it('builds the extension’s Info.plist from its file, as the app’s is', () => {
    const project = useInfoPlistFileVersions(XcodeProject.open(FIXTURE));
    for (const s of settings(byProductType(project, EXTENSION_TYPE))) {
      expect(s.GENERATE_INFOPLIST_FILE).toBe('NO');
      expect(s.INFOPLIST_FILE).toMatch(
        /^"?\.\.\/modules\/widgets\/targets\/Widgets\/Info\.plist"?$/,
      );
    }
    for (const s of settings(byProductType(project, APP_TYPE))) {
      expect(s).not.toHaveProperty('GENERATE_INFOPLIST_FILE');
    }
  });

  it('is safe to apply twice', () => {
    const once = useInfoPlistFileVersions(XcodeProject.open(FIXTURE));
    const twice = useInfoPlistFileVersions(once);
    expect(
      settings(byProductType(twice, EXTENSION_TYPE)).map((s) => s.GENERATE_INFOPLIST_FILE),
    ).toEqual(['NO', 'NO']);
  });

  it('gives every target the store version', () => {
    // apple-targets copies `version` into MARKETING_VERSION on every target.
    const project = useInfoPlistFileVersions(XcodeProject.open(FIXTURE));
    for (const target of targets(project)) {
      for (const s of settings(target)) expect(String(s.MARKETING_VERSION)).toBe(APP_STORE_VERSION);
    }
  });

  it('registers its change on the same Xcode project mod as apple-targets', () => {
    const config = withExtensionTargets(
      {
        name: 'Sightroute',
        slug: 'sightroute',
        version: APP_STORE_VERSION,
        ios: { bundleIdentifier: 'app.sightroute' },
        _internal: { projectRoot: APP },
      },
      { root: './modules/widgets/targets', appleTeamId: 'TEAM' },
    ) as { mods?: { ios?: Record<string, unknown> } };
    expect(typeof config.mods?.ios?.xcodeProjectBeta2).toBe('function');
  });

  describe.each(TARGET_FOLDERS)('%s/Info.plist', (folder) => {
    const raw = readFileSync(join(folder, 'Info.plist'), 'utf8');
    const info = plist.parse(raw) as Record<string, unknown>;
    const targetConfig = JSON.parse(
      readFileSync(join(folder, 'expo-target.config.json'), 'utf8'),
    ) as {
      displayName: string;
    };

    it('takes its versions from the build settings, as the app’s template does', () => {
      expect(info.CFBundleVersion).toBe('$(CURRENT_PROJECT_VERSION)');
      expect(info.CFBundleShortVersionString).toBe('$(MARKETING_VERSION)');
    });

    it('keeps the number EAS writes into it, as Xcode will read it', () => {
      // What @expo/build-tools updateVersionsAsync does to each signed target's Info.plist.
      const written = plist.parse(raw) as Record<string, unknown>;
      written.CFBundleVersion = '6';
      const reread = plist.parse(plist.build(written)) as Record<string, unknown>;
      expect(reread.CFBundleVersion).toBe('6');
      expect(reread.NSExtension).toEqual(info.NSExtension);
    });

    it('has every key Xcode used to generate for it', () => {
      expect(info).toMatchObject({
        CFBundleDevelopmentRegion: '$(DEVELOPMENT_LANGUAGE)',
        CFBundleDisplayName: targetConfig.displayName,
        CFBundleExecutable: '$(EXECUTABLE_NAME)',
        CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
        CFBundleInfoDictionaryVersion: '6.0',
        CFBundleName: '$(PRODUCT_NAME)',
        CFBundlePackageType: '$(PRODUCT_BUNDLE_PACKAGE_TYPE)',
        NSExtension: { NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' },
      });
    });
  });
});
