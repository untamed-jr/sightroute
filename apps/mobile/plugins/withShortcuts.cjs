/**
 * Expo config plugin that puts Siri and Shortcuts in the iOS build: the App Intents and their
 * Siri phrases (`modules/shortcuts/app-target/SightrouteAppShortcuts.swift`), compiled into the
 * app target.
 *
 * iOS finds App Shortcuts in the app's own target, not in a pod, so the file is copied there.
 * It needs no entitlement, no Info.plist key and no new target: the app's signing does not
 * change. `app.config.ts` still applies this plugin only when `SIGHTROUTE_SHORTCUTS=1`, so a
 * build without the flag has no intents and is the build it was before.
 *
 * Plain CommonJS: Expo loads `app.config.ts` on its own, without resolving TypeScript imports.
 */
const fs = require('node:fs');
const path = require('node:path');

const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

const APP_SHORTCUTS_FILE = 'SightrouteAppShortcuts.swift';
/** Where the file lives in the repository, relative to the app. */
const APP_SHORTCUTS_SOURCE = path.join('modules', 'shortcuts', 'app-target', APP_SHORTCUTS_FILE);

function withShortcuts(config) {
  return withXcodeProject(config, (mod) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    const source = path.join(mod.modRequest.projectRoot, APP_SHORTCUTS_SOURCE);
    const destination = path.join(
      mod.modRequest.platformProjectRoot,
      projectName,
      APP_SHORTCUTS_FILE,
    );
    fs.copyFileSync(source, destination);

    const filepath = `${projectName}/${APP_SHORTCUTS_FILE}`;
    if (!mod.modResults.hasFile(filepath)) {
      mod.modResults = IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath,
        groupName: projectName,
        project: mod.modResults,
      });
    }
    return mod;
  });
}

module.exports = withShortcuts;
module.exports.APP_SHORTCUTS_FILE = APP_SHORTCUTS_FILE;
module.exports.APP_SHORTCUTS_SOURCE = APP_SHORTCUTS_SOURCE;
