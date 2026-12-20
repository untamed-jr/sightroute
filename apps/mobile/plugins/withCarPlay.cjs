/**
 * Expo config plugin that turns CarPlay on for the iOS build: the navigation entitlement, the
 * CarPlay scene in Info.plist, and the scene delegate compiled into the app target.
 *
 * All three go together. A build with the entitlement needs a provisioning profile that carries
 * it, so `app.config.ts` applies this plugin only when `SIGHTROUTE_CARPLAY=1`. Without it the app
 * has no CarPlay scene and iOS never offers it to the car.
 *
 * Plain CommonJS: Expo loads `app.config.ts` on its own, without resolving TypeScript imports.
 */
const fs = require('node:fs');
const path = require('node:path');

const {
  IOSConfig,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require('expo/config-plugins');

/** Apple's entitlement for CarPlay navigation apps. No other CarPlay entitlement may join it. */
const CARPLAY_ENTITLEMENT = 'com.apple.developer.carplay-maps';
const CARPLAY_SCENE_ROLE = 'CPTemplateApplicationSceneSessionRoleApplication';
const PHONE_SCENE_ROLE = 'UIWindowSceneSessionRoleApplication';
const SCENE_DELEGATE_FILE = 'CarPlaySceneDelegate.swift';

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Adds the CarPlay scene to an Info.plist scene manifest, keeping whatever is already there (the
 * Expo template's phone scene).
 */
function addCarPlayScene(infoPlist) {
  const manifest = isRecord(infoPlist.UIApplicationSceneManifest)
    ? infoPlist.UIApplicationSceneManifest
    : {};
  const configurations = isRecord(manifest.UISceneConfigurations)
    ? manifest.UISceneConfigurations
    : {};
  infoPlist.UIApplicationSceneManifest = {
    ...manifest,
    // The phone window and the car display are two scenes of one app, live at the same time.
    UIApplicationSupportsMultipleScenes: true,
    UISceneConfigurations: {
      // The template declares the phone scene; this is only a fallback if it ever stops.
      [PHONE_SCENE_ROLE]: [
        {
          UISceneConfigurationName: 'Default Configuration',
          UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
        },
      ],
      ...configurations,
      [CARPLAY_SCENE_ROLE]: [
        {
          UISceneClassName: 'CPTemplateApplicationScene',
          UISceneConfigurationName: 'CarPlay',
          UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).CarPlaySceneDelegate',
        },
      ],
    },
  };
  return infoPlist;
}

function withCarPlay(config) {
  config = withEntitlementsPlist(config, (mod) => {
    mod.modResults[CARPLAY_ENTITLEMENT] = true;
    return mod;
  });

  config = withInfoPlist(config, (mod) => {
    addCarPlayScene(mod.modResults);
    return mod;
  });

  // The scene delegate has to be in the app target: only there can Swift reach the React Native
  // factory the app delegate owns. Its source lives with the rest of the CarPlay module.
  return withXcodeProject(config, (mod) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    const source = path.join(
      mod.modRequest.projectRoot,
      'modules',
      'carplay',
      'app-target',
      SCENE_DELEGATE_FILE,
    );
    const destination = path.join(
      mod.modRequest.platformProjectRoot,
      projectName,
      SCENE_DELEGATE_FILE,
    );
    fs.copyFileSync(source, destination);

    const filepath = `${projectName}/${SCENE_DELEGATE_FILE}`;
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

module.exports = withCarPlay;
module.exports.addCarPlayScene = addCarPlayScene;
module.exports.CARPLAY_ENTITLEMENT = CARPLAY_ENTITLEMENT;
module.exports.CARPLAY_SCENE_ROLE = CARPLAY_SCENE_ROLE;
