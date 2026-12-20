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
 * Plain CommonJS: Expo loads `app.config.ts` on its own, without resolving TypeScript imports.
 */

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
  return withAppleTargets(config, { appleTeamId: props.appleTeamId, root: props.root });
}

module.exports = withExtensionTargets;
