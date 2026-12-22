import { describe, expect, it } from 'vitest';

import { pickDeviceType, pickRuntime, type DeviceType } from '../src/simulators';

const type = (name: string): DeviceType => ({
  name,
  identifier: `com.apple.CoreSimulator.SimDeviceType.${name.replace(/ /g, '-')}`,
});

describe('pickDeviceType', () => {
  const types = [
    'iPhone 16 Pro',
    'iPhone 17 Pro Max',
    'iPhone 17 Pro',
    'iPhone 18 Pro Max',
    'iPhone 18 Pro',
    'iPhone Duo',
  ].map(type);

  it('takes the iPhone 18 Pro Max and Pro', () => {
    expect(pickDeviceType(types, '6.9')?.name).toBe('iPhone 18 Pro Max');
    expect(pickDeviceType(types, '6.3')?.name).toBe('iPhone 18 Pro');
    expect(pickDeviceType(types, 'duo-inner')?.name).toBe('iPhone Duo');
  });

  it('falls back to the newest Pro Max or Pro', () => {
    const older = types.filter((t) => !t.name.startsWith('iPhone 18'));
    expect(pickDeviceType(older, '6.9')?.name).toBe('iPhone 17 Pro Max');
    expect(pickDeviceType(older, '6.3')?.name).toBe('iPhone 17 Pro');
    expect(pickDeviceType([type('iPhone Duo')], '6.9')).toBeUndefined();
  });
});

describe('pickRuntime', () => {
  it('takes the newest available iOS runtime that runs the device', () => {
    const t = type('iPhone 18 Pro');
    const runtimes = [
      {
        identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-26-4',
        version: '26.4',
        platform: 'iOS',
      },
      {
        identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-1',
        version: '27.1',
        platform: 'iOS',
      },
      {
        identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2',
        version: '27.2',
        platform: 'iOS',
        isAvailable: false,
      },
      {
        identifier: 'com.apple.CoreSimulator.SimRuntime.watchOS-13-1',
        version: '13.1',
        platform: 'watchOS',
      },
      {
        identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-10',
        version: '27.10',
        platform: 'iOS',
        supportedDeviceTypes: [],
      },
    ];
    expect(pickRuntime(runtimes, t)?.version).toBe('27.1');
  });
});
