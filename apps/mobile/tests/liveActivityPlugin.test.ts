import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import withLiveActivity from '../plugins/withLiveActivity.cjs';

const MODULE_DIR = join(__dirname, '..', 'modules', 'live-activity');
const TARGET_DIR = join(MODULE_DIR, 'targets', 'LiveActivity');

function read(...parts: string[]): string {
  return readFileSync(join(...parts), 'utf8');
}

describe('Live Activity config plugin', () => {
  it('declares Live Activity support in Info.plist, keeping the rest', () => {
    const plist = withLiveActivity.addLiveActivitySupport({ CFBundleName: 'Sightroute' });
    expect(plist).toEqual({ CFBundleName: 'Sightroute', NSSupportsLiveActivities: true });
  });

  it('never asks for frequent updates or push: updates are local only', () => {
    const plist = withLiveActivity.addLiveActivitySupport({});
    expect(Object.keys(plist)).toEqual(['NSSupportsLiveActivities']);
    const swift = read(MODULE_DIR, 'ios', 'TripActivities.swift');
    expect(swift).toContain('pushType: nil');
    expect(swift).not.toMatch(/pushTokenUpdates|pushToStartToken/);
  });

  it('points the target generator at the module’s targets folder', () => {
    expect(withLiveActivity.TARGETS_ROOT).toBe('./modules/live-activity/targets');
  });
});

describe('Live Activity extension target', () => {
  const config = JSON.parse(read(TARGET_DIR, 'expo-target.config.json')) as Record<string, unknown>;

  it('is a widget extension with its own bundle ID under the app’s', () => {
    expect(config.type).toBe('widget');
    expect(config.name).toBe('LiveActivity');
    // A leading dot appends to the app's bundle ID: app.sightroute.LiveActivity.
    expect(config.bundleIdentifier).toBe('.LiveActivity');
  });

  it('runs on every iOS version the app does', () => {
    const appConfig = read(__dirname, '..', 'app.config.ts');
    const appTarget = /deploymentTarget: '([\d.]+)'/.exec(appConfig)?.[1];
    expect(appTarget).toBeDefined();
    expect(config.deploymentTarget).toBe(appTarget);
  });

  it('needs no entitlement and no app group, so the app’s own signing does not change', () => {
    expect(config).not.toHaveProperty('entitlements');
  });

  it('shares one definition of the activity with the app', () => {
    const inApp = read(MODULE_DIR, 'ios', 'SightrouteTripAttributes.swift');
    const inExtension = read(TARGET_DIR, 'SightrouteTripAttributes.swift');
    expect(inExtension).toBe(inApp);
  });

  it('has a field in Swift for everything JavaScript sends', () => {
    const attributes = read(MODULE_DIR, 'ios', 'SightrouteTripAttributes.swift');
    const record = read(MODULE_DIR, 'ios', 'LiveActivityModule.swift');
    const types = read(MODULE_DIR, 'src', 'LiveActivity.types.ts');
    const stateBlock = /export interface LiveActivityState \{([\s\S]*?)\n\}/.exec(types)?.[1] ?? '';
    const keys = [...stateBlock.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(5);
    for (const key of keys) {
      expect(record).toContain(`@Field var ${key}:`);
      const swiftName = key === 'arrivalEpochSeconds' ? 'arrival' : key;
      expect(attributes).toContain(`var ${swiftName}:`);
    }
  });
});
