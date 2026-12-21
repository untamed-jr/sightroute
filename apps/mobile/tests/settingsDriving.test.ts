import { describe, expect, it, jest } from '@jest/globals';

import { DEFAULT_SETTINGS, PUCK_STYLES, sanitizeSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('driving settings', () => {
  it('default to the original dot, the sign on, 5 over and no chime', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      puckStyle: 'dot',
      showSpeedLimit: true,
      speedingThreshold: 5,
      speedingChime: false,
    });
  });

  it('keep valid stored values', () => {
    for (const puckStyle of PUCK_STYLES) {
      expect(sanitizeSettings({ puckStyle })).toEqual({ puckStyle });
    }
    expect(
      sanitizeSettings({ speedingThreshold: 10, showSpeedLimit: false, speedingChime: true }),
    ).toEqual({ speedingThreshold: 10, showSpeedLimit: false, speedingChime: true });
    expect(sanitizeSettings({ speedingThreshold: 0 })).toEqual({ speedingThreshold: 0 });
  });

  it('drop unknown or mistyped values, so older or corrupt storage keeps the defaults', () => {
    expect(
      sanitizeSettings({
        puckStyle: 'spaceship',
        speedingThreshold: 7,
        showSpeedLimit: 'yes',
        speedingChime: 1,
      }),
    ).toEqual({});
  });
});

describe('offline speed-limit settings', () => {
  it('download the packs automatically, on Wi-Fi only, by default', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      speedLimitPacksAuto: true,
      speedLimitPacksWifiOnly: true,
    });
  });

  it('keep stored booleans and drop anything else', () => {
    expect(
      sanitizeSettings({ speedLimitPacksAuto: false, speedLimitPacksWifiOnly: false }),
    ).toEqual({ speedLimitPacksAuto: false, speedLimitPacksWifiOnly: false });
    expect(sanitizeSettings({ speedLimitPacksAuto: 'no', speedLimitPacksWifiOnly: 0 })).toEqual({});
  });
});
