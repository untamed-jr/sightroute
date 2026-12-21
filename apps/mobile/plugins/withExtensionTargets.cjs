/**
 * Expo config plugin that generates the app's widget extension target with
 * `@bacons/apple-targets`.
 *
 * An app built here has at most one widget extension. The library can be applied only once per
 * build, and version 5.0 cannot generate two targets of the `widget` type (the second replaces
 * the first). So `app.config.ts` picks one targets folder:
 *
 * - widgets on (`SIGHTROUTE_WIDGETS=1`): `modules/widgets/targets`, whose `Widgets` extension
 *   holds the widgets and also draws the Live Activity;
 * - only the Live Activity on (`SIGHTROUTE_LIVE_ACTIVITY=1`): `modules/live-activity/targets`,
 *   whose `LiveActivity` extension is what it has always been;
 * - neither: this plugin is not applied and the project has one target.
 *
 * The library also declares the target to EAS
 * (`extra.eas.build.experimental.ios.appExtensions`) so EAS can sign it.
 *
 * It then has the extension's Info.plist built from its file, not from build settings
 * (`useInfoPlistFileVersions`), so the extension carries the app's build number.
 *
 * Plain CommonJS: Expo loads `app.config.ts` on its own, without resolving TypeScript imports.
 */

const APP_EXTENSION = 'com.apple.product-type.app-extension';

/**
 * Has Xcode build each app extension's Info.plist from the extension's own file
 * (`GENERATE_INFOPLIST_FILE = NO`), as it does for the app.
 *
 * apple-targets generates the plist (`GENERATE_INFOPLIST_FILE = YES`), and then Xcode takes
 * CFBundleVersion from CURRENT_PROJECT_VERSION, fixed at prebuild (1). EAS learns the build number
 * only after prebuild (remote app versions) and writes it into each signed target's Info.plist
 * file; the generated value won over it, so App Store Connect warned that the extension's build
 * ('1') did not match the app's. The targets' Info.plist files now hold every key Xcode generated,
 * with CFBundleVersion `$(CURRENT_PROJECT_VERSION)` and CFBundleShortVersionString
 * `$(MARKETING_VERSION)` until EAS writes the number in. Takes and returns an `@bacons/xcode`
 * project.
 */
function useInfoPlistFileVersions(project) {
  for (const target of project.rootObject.props.targets) {
    if (target.props.productType === APP_EXTENSION && target.props.buildConfigurationList) {
      target.setBuildSetting('GENERATE_INFOPLIST_FILE', 'NO');
    }
  }
  return project;
}

/**
 * `props.root`: the targets folder, relative to the app. `props.appleTeamId`: the Apple team
 * both targets are signed for.
 */
function withExtensionTargets(config, props = {}) {
  if (typeof props.root !== 'string' || props.root === '') {
    throw new Error('withExtensionTargets: needs the targets folder (props.root)');
  }
  // Required here, not at the top: the library is only needed when a flag is on.
  const withAppleTargets = require('@bacons/apple-targets/app.plugin');
  const { withXcodeProjectBeta } = require('@bacons/apple-targets/build/with-bacons-xcode');
  // The same Xcode project mod apple-targets edits the project in, which runs the last-added
  // change first: added before apple-targets, this runs after it has made the targets.
  config = withXcodeProjectBeta(config, (mod) => {
    useInfoPlistFileVersions(mod.modResults);
    return mod;
  });
  return withAppleTargets(config, { appleTeamId: props.appleTeamId, root: props.root });
}

withExtensionTargets.useInfoPlistFileVersions = useInfoPlistFileVersions;

module.exports = withExtensionTargets;
