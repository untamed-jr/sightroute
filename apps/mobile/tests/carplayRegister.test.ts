import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import Constants from 'expo-constants';
import { AppRegistry } from 'react-native';

const mockStart = jest.fn();
const mockStartCameraData = jest.fn(async () => undefined);

// A flag-off iOS build still links the native module: only the build flag may turn CarPlay on.
jest.mock('../modules/carplay', () => ({
  CarPlayModule: {},
  CARPLAY_SURFACE: 'SightrouteCarPlay',
}));
jest.mock('../src/data/useCameraIndex', () => ({ startCameraData: () => mockStartCameraData() }));
jest.mock('../src/nav/locationTask', () => ({}));
jest.mock('../src/carplay/CarPlayRoot', () => ({ CarPlayRoot: () => null }));
jest.mock('../src/carplay/controller', () => ({
  createCarPlayController: () => ({ start: () => mockStart() }),
  defaultCarPlayDeps: {},
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { registerCarPlay } from '../src/carplay/register';

function setFlag(carplay: unknown) {
  (Constants as { expoConfig: { extra: Record<string, unknown> } }).expoConfig.extra = { carplay };
}

describe('registerCarPlay', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(AppRegistry, 'registerComponent').mockImplementation(() => 'x');
  });

  it('does nothing in a build made without the CarPlay flag', () => {
    setFlag(undefined);
    registerCarPlay();
    expect(AppRegistry.registerComponent).not.toHaveBeenCalled();
    expect(mockStartCameraData).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('registers the car screen when the build has the flag', () => {
    setFlag(true);
    registerCarPlay();
    expect(AppRegistry.registerComponent).toHaveBeenCalledWith(
      'SightrouteCarPlay',
      expect.any(Function),
    );
    expect(mockStart).toHaveBeenCalled();
  });
});
