import { describe, expect, it } from '@jest/globals';

import withCarPlay from '../plugins/withCarPlay.cjs';

const { addCarPlayScene, CARPLAY_ENTITLEMENT, CARPLAY_SCENE_ROLE } = withCarPlay;
const PHONE_ROLE = 'UIWindowSceneSessionRoleApplication';

type Manifest = {
  UIApplicationSupportsMultipleScenes: boolean;
  UISceneConfigurations: Record<string, Record<string, string>[]>;
};

describe('CarPlay config plugin', () => {
  it('asks for the navigation entitlement and no other CarPlay entitlement', () => {
    expect(CARPLAY_ENTITLEMENT).toBe('com.apple.developer.carplay-maps');
  });

  it('adds the CarPlay scene next to the template’s phone scene', () => {
    const phone = {
      UISceneConfigurationName: 'Default Configuration',
      UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
    };
    const plist = addCarPlayScene({
      CFBundleName: 'Sightroute',
      UIApplicationSceneManifest: {
        UIApplicationSupportsMultipleScenes: false,
        UISceneConfigurations: { [PHONE_ROLE]: [phone] },
      },
    });
    const manifest = plist.UIApplicationSceneManifest as Manifest;
    expect(plist.CFBundleName).toBe('Sightroute');
    expect(manifest.UIApplicationSupportsMultipleScenes).toBe(true);
    expect(manifest.UISceneConfigurations[PHONE_ROLE]).toEqual([phone]);
    expect(manifest.UISceneConfigurations[CARPLAY_SCENE_ROLE]).toEqual([
      {
        UISceneClassName: 'CPTemplateApplicationScene',
        UISceneConfigurationName: 'CarPlay',
        UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).CarPlaySceneDelegate',
      },
    ]);
  });

  it('declares both scenes when the plist has no scene manifest', () => {
    const manifest = addCarPlayScene({}).UIApplicationSceneManifest as Manifest;
    expect(Object.keys(manifest.UISceneConfigurations).sort()).toEqual(
      [CARPLAY_SCENE_ROLE, PHONE_ROLE].sort(),
    );
  });

  it('is safe to apply twice', () => {
    const once = addCarPlayScene({});
    const twice = addCarPlayScene(JSON.parse(JSON.stringify(once)) as Record<string, unknown>);
    expect(twice).toEqual(once);
  });
});
