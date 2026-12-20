import type { ConfigPlugin } from 'expo/config-plugins';

declare const withCarPlay: ConfigPlugin & {
  addCarPlayScene(infoPlist: Record<string, unknown>): Record<string, unknown>;
  CARPLAY_ENTITLEMENT: string;
  CARPLAY_SCENE_ROLE: string;
};

export = withCarPlay;
