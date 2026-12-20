import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, type Camera, type Place } from '@sightroute/core';
import Constants from 'expo-constants';

import type { WidgetSnapshot } from '../modules/widgets';
import { widgetStrings } from '../src/i18n/widgets';
import { countNearby } from '../src/map/cameraFeatures';
import { usePlaces } from '../src/state/places';
import { useSettings } from '../src/state/settings';
import {
  buildWidgetSnapshot,
  isCoordinateFree,
  WIDGET_SNAPSHOT_KEYS,
} from '../src/widgets/snapshot';
import { createWidgetSync, REFRESH_AFTER_MS, widgetsBuilt } from '../src/widgets/sync';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

// Coordinates no other number in a snapshot could be mistaken for.
const LAT = 37.123456;
const LON = -122.654321;
const HOME: Place = { id: 'h', name: 'Casa Azul', label: '77 Secret Lane', lat: LAT, lon: LON };
const NOW_MS = 1_800_000_000_123;

function fakeNative(supported = true) {
  const written: WidgetSnapshot[] = [];
  return {
    written,
    native: {
      isSupported: jest.fn(() => supported),
      writeSnapshot: jest.fn((snapshot: WidgetSnapshot) => {
        written.push(snapshot);
        return true;
      }),
    },
  };
}

describe('buildWidgetSnapshot', () => {
  it('holds the count, the time, whether Home is set and ready-made wording, nothing else', () => {
    const snapshot = buildWidgetSnapshot({
      count: 12,
      homeSet: true,
      units: 'imperial',
      nowMs: NOW_MS,
    });
    expect(snapshot).toEqual({
      cameraCount: 12,
      updatedAtEpochSeconds: 1_800_000_000,
      homeSet: true,
      countCaption: 'cameras within 1 mile',
      noCountText: widgetStrings.noCount,
      routeHomeLabel: widgetStrings.routeHome,
      driveLabel: widgetStrings.drive,
    });
    expect(Object.keys(snapshot).sort()).toEqual([...WIDGET_SNAPSHOT_KEYS].sort());
  });

  it('words the caption for one camera and for kilometres', () => {
    const one = buildWidgetSnapshot({ count: 1, homeSet: false, units: 'metric', nowMs: NOW_MS });
    expect(one.countCaption).toBe('camera within 1.6 km');
  });

  it('has no count when none is known', () => {
    const none = buildWidgetSnapshot({
      count: undefined,
      homeSet: false,
      units: 'imperial',
      nowMs: NOW_MS,
    });
    expect(none.cameraCount).toBeNull();
    expect(isCoordinateFree(none)).toBe(true);
  });

  it('rounds a count that is not a whole number and never goes below zero', () => {
    const args = { homeSet: false, units: 'imperial', nowMs: NOW_MS } as const;
    expect(buildWidgetSnapshot({ ...args, count: 3.7 }).cameraCount).toBe(4);
    expect(buildWidgetSnapshot({ ...args, count: -2 }).cameraCount).toBe(0);
    expect(buildWidgetSnapshot({ ...args, count: Number.NaN }).cameraCount).toBeNull();
  });
});

describe('isCoordinateFree', () => {
  const good = buildWidgetSnapshot({ count: 5, homeSet: true, units: 'imperial', nowMs: NOW_MS });

  it('accepts what the builder makes', () => {
    expect(isCoordinateFree(good)).toBe(true);
  });

  it('refuses any extra field, whatever it is called', () => {
    expect(isCoordinateFree({ ...good, lat: LAT })).toBe(false);
    expect(isCoordinateFree({ ...good, home: HOME })).toBe(false);
    expect(isCoordinateFree({ ...good, note: 'x' })).toBe(false);
  });

  it('refuses a number that could be a coordinate', () => {
    expect(isCoordinateFree({ ...good, cameraCount: LAT })).toBe(false);
    expect(isCoordinateFree({ ...good, cameraCount: -122 })).toBe(false);
    expect(isCoordinateFree({ ...good, updatedAtEpochSeconds: LON })).toBe(false);
    expect(isCoordinateFree({ ...good, updatedAtEpochSeconds: 1_800_000_000.5 })).toBe(false);
  });

  it('refuses wording that is not the app’s own, such as a place name or an address', () => {
    expect(isCoordinateFree({ ...good, routeHomeLabel: HOME.label })).toBe(false);
    expect(isCoordinateFree({ ...good, countCaption: `${LAT},${LON}` })).toBe(false);
    expect(isCoordinateFree({ ...good, driveLabel: 'Drive to Casa Azul' })).toBe(false);
  });

  it('refuses a missing field and anything that is not a snapshot', () => {
    const { homeSet: _homeSet, ...missing } = good;
    expect(isCoordinateFree(missing)).toBe(false);
    expect(isCoordinateFree({ ...good, homeSet: 'yes' })).toBe(false);
    expect(isCoordinateFree(null)).toBe(false);
    expect(isCoordinateFree('snapshot')).toBe(false);
  });
});

describe('widget sync', () => {
  let nowMs = NOW_MS;
  const deps = { now: () => nowMs };

  beforeEach(() => {
    nowMs = NOW_MS;
    usePlaces.getState().clearAll();
    useSettings.getState().resetAll();
  });

  it('writes the count taken at a real position, and nothing of the position or of Home', () => {
    const cameras: Camera[] = [
      { id: 'a', lat: LAT + 0.001, lon: LON, type: 'alpr', directions: [] },
      { id: 'b', lat: LAT, lon: LON + 0.002, type: 'speed', directions: [] },
      { id: 'far', lat: LAT + 1, lon: LON, type: 'alpr', directions: [] },
    ];
    usePlaces.getState().setHome(HOME);
    const fake = fakeNative();
    const sync = createWidgetSync(fake.native, deps);
    sync.start();
    const count = countNearby(new CameraIndex(cameras), { lat: LAT, lon: LON }, ['alpr', 'speed']);
    sync.setNearbyCount(count);

    expect(fake.written).toHaveLength(1);
    const snapshot = fake.written[0]!;
    expect(snapshot.cameraCount).toBe(2);
    expect(snapshot.homeSet).toBe(true);
    expect(isCoordinateFree(snapshot)).toBe(true);
    const stored = JSON.stringify(snapshot);
    for (const secret of ['37.12', '122.65', '37', '-122', 'Casa', 'Secret', 'Lane']) {
      expect(stored).not.toContain(secret);
    }
  });

  it('writes again only when what the widget shows changes', () => {
    const fake = fakeNative();
    const sync = createWidgetSync(fake.native, deps);
    sync.start();
    sync.setNearbyCount(4);
    sync.setNearbyCount(4);
    nowMs += 60_000;
    sync.setNearbyCount(4);
    expect(fake.written).toHaveLength(1);
    sync.setNearbyCount(5);
    expect(fake.written.map((s) => s.cameraCount)).toEqual([4, 5]);
  });

  it('refreshes the time of an unchanged count now and then', () => {
    const fake = fakeNative();
    const sync = createWidgetSync(fake.native, deps);
    sync.setNearbyCount(4);
    nowMs += REFRESH_AFTER_MS;
    sync.setNearbyCount(4);
    expect(fake.written).toHaveLength(2);
    expect(fake.written[1]!.updatedAtEpochSeconds).toBeGreaterThan(
      fake.written[0]!.updatedAtEpochSeconds,
    );
  });

  it('keeps the last count when the position is lost', () => {
    const fake = fakeNative();
    const sync = createWidgetSync(fake.native, deps);
    sync.setNearbyCount(4);
    sync.setNearbyCount(undefined);
    expect(fake.written).toHaveLength(1);
  });

  it('follows Home being saved and removed, and the units', () => {
    const fake = fakeNative();
    const sync = createWidgetSync(fake.native, deps);
    const stop = sync.start();
    sync.setNearbyCount(3);
    usePlaces.getState().setHome(HOME);
    usePlaces.getState().addRecent(HOME);
    useSettings.getState().set({ units: 'metric' });
    usePlaces.getState().clearAll();
    expect(fake.written.map((s) => [s.homeSet, s.countCaption])).toEqual([
      [false, 'cameras within 1 mile'],
      [true, 'cameras within 1 mile'],
      [true, 'cameras within 1.6 km'],
      [false, 'cameras within 1.6 km'],
    ]);
    stop();
    usePlaces.getState().setHome(HOME);
    expect(fake.written).toHaveLength(4);
  });

  it('writes nothing before there is anything to say', () => {
    const fake = fakeNative();
    createWidgetSync(fake.native, deps).start();
    expect(fake.written).toHaveLength(0);
  });

  it('does nothing without the native module or in a build without the App Group', () => {
    expect(() => createWidgetSync(null, deps).setNearbyCount(3)).not.toThrow();
    const fake = fakeNative(false);
    const sync = createWidgetSync(fake.native, deps);
    sync.start();
    sync.setNearbyCount(3);
    expect(fake.native.writeSnapshot).not.toHaveBeenCalled();
  });

  it('survives a native module that throws', () => {
    const fake = fakeNative();
    fake.native.writeSnapshot.mockImplementation(() => {
      throw new Error('no group');
    });
    expect(() => createWidgetSync(fake.native, deps).setNearbyCount(3)).not.toThrow();
  });
});

describe('widgetsBuilt', () => {
  const setExtra = (extra: Record<string, unknown>) => {
    (Constants as { expoConfig: { extra: Record<string, unknown> } }).expoConfig.extra = extra;
  };

  it('is true only in a build made with the widgets flag', () => {
    setExtra({});
    expect(widgetsBuilt()).toBe(false);
    setExtra({ widgets: 1 });
    expect(widgetsBuilt()).toBe(false);
    setExtra({ widgets: true });
    expect(widgetsBuilt()).toBe(true);
  });
});
