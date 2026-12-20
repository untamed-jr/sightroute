import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import withExtensionTargets from '../plugins/withExtensionTargets.cjs';
import withWidgets from '../plugins/withWidgets.cjs';
import { widgetStrings } from '../src/i18n/widgets';
import { parseShortcutLink } from '../src/shortcuts/links';
import { WIDGET_SNAPSHOT_KEYS } from '../src/widgets/snapshot';

const APP = join(__dirname, '..');
const MODULE_DIR = join(APP, 'modules', 'widgets');
const TARGET_DIR = join(MODULE_DIR, 'targets', 'Widgets');
const LIVE_ACTIVITY_DIR = join(APP, 'modules', 'live-activity');
const { APP_GROUP, APP_GROUPS_ENTITLEMENT, INFO_PLIST_KEY } = withWidgets;

function read(...parts: string[]): string {
  return readFileSync(join(...parts), 'utf8');
}

const widgetSwift = read(TARGET_DIR, 'NearbyWidget.swift');
const moduleSwift = read(MODULE_DIR, 'ios', 'WidgetsModule.swift');

describe('Widgets config plugin', () => {
  it('adds the App Group to the app’s entitlements, keeping what is there', () => {
    expect(APP_GROUP).toBe('group.app.sightroute');
    expect(withWidgets.addAppGroup({ 'aps-environment': 'production' })).toEqual({
      'aps-environment': 'production',
      [APP_GROUPS_ENTITLEMENT]: [APP_GROUP],
    });
    expect(withWidgets.addAppGroup({ [APP_GROUPS_ENTITLEMENT]: ['group.other'] })).toEqual({
      [APP_GROUPS_ENTITLEMENT]: ['group.other', APP_GROUP],
    });
  });

  it('is safe to apply twice', () => {
    const once = withWidgets.addAppGroup({});
    expect(withWidgets.addAppGroup({ ...once })).toEqual(once);
  });

  it('names the App Group in Info.plist, which is how the native module finds it', () => {
    expect(withWidgets.addAppGroupKey({ CFBundleName: 'Sightroute' })).toEqual({
      CFBundleName: 'Sightroute',
      [INFO_PLIST_KEY]: APP_GROUP,
    });
    expect(moduleSwift).toContain(`static let groupInfoKey = "${INFO_PLIST_KEY}"`);
    expect(widgetSwift).toContain(`forInfoDictionaryKey: "${INFO_PLIST_KEY}"`);
  });

  it('points the target generator at the module’s targets folder', () => {
    expect(withWidgets.TARGETS_ROOT).toBe('./modules/widgets/targets');
  });

  it('asks for nothing but the App Group: no push, no location, no network entitlement', () => {
    const plugin = read(APP, 'plugins', 'withWidgets.cjs').replace(/\/\*[\s\S]*?\*\//g, '');
    const entitlementKeys = [...plugin.matchAll(/'(com\.apple\.[\w.-]+|aps-environment)'/g)].map(
      (m) => m[1],
    );
    expect(entitlementKeys).toEqual([APP_GROUPS_ENTITLEMENT]);
  });
});

describe('withExtensionTargets', () => {
  it('refuses to run without a targets folder', () => {
    expect(() => withExtensionTargets({ name: 'x', slug: 'x' }, {})).toThrow(/targets folder/);
  });
});

describe('Widgets extension target', () => {
  const config = JSON.parse(read(TARGET_DIR, 'expo-target.config.json')) as Record<string, unknown>;

  it('is a widget extension with its own bundle ID under the app’s', () => {
    expect(config.type).toBe('widget');
    expect(config.name).toBe('Widgets');
    // A leading dot appends to the app's bundle ID: app.sightroute.Widgets.
    expect(config.bundleIdentifier).toBe('.Widgets');
  });

  it('runs on every iOS version the app does', () => {
    const appTarget = /deploymentTarget: '([\d.]+)'/.exec(read(APP, 'app.config.ts'))?.[1];
    expect(appTarget).toBeDefined();
    expect(config.deploymentTarget).toBe(appTarget);
    expect(read(MODULE_DIR, 'ios', 'SightrouteWidgets.podspec')).toContain(
      `:ios => '${appTarget}'`,
    );
    // Newer APIs are used only behind an availability check.
    expect(widgetSwift.match(/containerBackground/g)).toHaveLength(2);
    expect(widgetSwift.match(/#available\(iOS 17\.0, \*\)/g)).toHaveLength(2);
  });

  it('shares one App Group with the app, and has no other entitlement', () => {
    expect(config.entitlements).toEqual({ [APP_GROUPS_ENTITLEMENT]: [APP_GROUP] });
    const plist = read(TARGET_DIR, 'Info.plist');
    expect(plist).toContain(`<key>${INFO_PLIST_KEY}</key>\n    <string>${APP_GROUP}</string>`);
  });

  // @bacons/apple-targets 5.0 links ActivityKit into every `widget` target anyway; naming it, as
  // the Live Activity target does, keeps the extension from depending on that default.
  it('links the frameworks the Live Activity extension does, since it draws the Live Activity too', () => {
    const liveActivity = JSON.parse(
      read(LIVE_ACTIVITY_DIR, 'targets', 'LiveActivity', 'expo-target.config.json'),
    ) as { frameworks?: string[] };
    expect(liveActivity.frameworks).toContain('ActivityKit');
    for (const framework of liveActivity.frameworks ?? []) {
      expect(config.frameworks).toContain(framework);
    }
  });

  it('has one entry point', () => {
    const swift = readdirSync(TARGET_DIR).filter((f) => f.endsWith('.swift'));
    const mains = swift.filter((f) => /^@main$/m.test(read(TARGET_DIR, f)));
    expect(mains).toEqual(['WidgetsBundle.swift']);
    const liveActivityTarget = join(LIVE_ACTIVITY_DIR, 'targets', 'LiveActivity');
    const liveActivityMains = readdirSync(liveActivityTarget).filter(
      (f) => f.endsWith('.swift') && /^@main$/m.test(read(liveActivityTarget, f)),
    );
    expect(liveActivityMains).toEqual(['LiveActivityBundle.swift']);
  });

  it('offers the two Home Screen sizes and the two Lock Screen sizes', () => {
    expect(widgetSwift).toContain(
      '.supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])',
    );
  });

  it('opens links the app knows', () => {
    const links = [...widgetSwift.matchAll(/URL\(string: "([^"]+)"\)/g)].map((m) => m[1]!);
    expect(links).toEqual(['sightroute://shortcut/privacy-home', 'sightroute://drive']);
    expect(links.map(parseShortcutLink)).toEqual(['privacy-home', 'drive']);
  });

  it('draws the Live Activity too, from the same files as the Live Activity’s own extension', () => {
    expect(read(TARGET_DIR, 'WidgetsBundle.swift')).toMatch(
      /NearbyWidget\(\)\n\s+TripLiveActivity\(\)/,
    );
    const own = join(LIVE_ACTIVITY_DIR, 'targets', 'LiveActivity');
    for (const file of ['TripLiveActivity.swift', 'SightrouteTripAttributes.swift']) {
      expect(read(TARGET_DIR, file)).toBe(read(own, file));
    }
    expect(read(TARGET_DIR, 'SightrouteTripAttributes.swift')).toBe(
      read(LIVE_ACTIVITY_DIR, 'ios', 'SightrouteTripAttributes.swift'),
    );
  });
});

describe('widget snapshot, in Swift', () => {
  const fields = [...moduleSwift.matchAll(/@Field var (\w+):/g)].map((m) => m[1]!);

  it('has a field for everything JavaScript sends, and no other', () => {
    expect([...fields].sort()).toEqual([...WIDGET_SNAPSHOT_KEYS].sort());
    const types = read(MODULE_DIR, 'src', 'Widgets.types.ts');
    const block = /export interface WidgetSnapshot \{([\s\S]*?)\n\}/.exec(types)?.[1] ?? '';
    const keys = [...block.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]!);
    expect(keys.sort()).toEqual([...WIDGET_SNAPSHOT_KEYS].sort());
  });

  it('stores exactly those fields, under their own names', () => {
    const storedBlock = /var stored: \[String: Any\] \{([\s\S]*?)\n {2}\}/.exec(moduleSwift)?.[1];
    const stored = [...(storedBlock ?? '').matchAll(/"(\w+)"/g)].map((m) => m[1]!);
    expect(stored.sort()).toEqual([...WIDGET_SNAPSHOT_KEYS].sort());
  });

  it('is read by the widget under the same names, from the same place', () => {
    const readKeys = [...widgetSwift.matchAll(/stored\["(\w+)"\]/g)].map((m) => m[1]!);
    expect(readKeys.sort()).toEqual([...WIDGET_SNAPSHOT_KEYS].sort());
    expect(moduleSwift).toContain('static let snapshotKey = "snapshot"');
    expect(widgetSwift).toContain('dictionary(forKey: "snapshot")');
  });

  it('has no way to hold a position: no coordinate field, no location framework', () => {
    for (const file of [moduleSwift, widgetSwift, read(TARGET_DIR, 'WidgetsBundle.swift')]) {
      expect(file).not.toMatch(/CoreLocation|CLLocation|latitude|longitude|\blat\b|\blon\b/i);
    }
    expect(JSON.stringify(WIDGET_SNAPSHOT_KEYS)).not.toMatch(
      /lat|lon|coord|position|place|address/i,
    );
  });

  it('sends nothing anywhere: the widget and the module have no network code', () => {
    for (const file of [moduleSwift, widgetSwift]) {
      expect(file).not.toMatch(/URLSession|URLRequest|NWConnection|pushTo|pushType/);
    }
  });

  it('is known to JavaScript by the name Swift gives it', () => {
    expect(moduleSwift).toContain('Name("SightrouteWidgets")');
    expect(read(MODULE_DIR, 'src', 'WidgetsModule.ts')).toContain(
      "requireOptionalNativeModule<WidgetsNativeModule>('SightrouteWidgets')",
    );
    expect(moduleSwift).toContain('Function("isSupported")');
    expect(moduleSwift).toContain('Function("writeSnapshot")');
  });
});

describe('widget wording in Swift', () => {
  const block = /enum WidgetStrings \{([\s\S]*?)\n\}/.exec(widgetSwift)?.[1] ?? '';
  const swiftStrings = Object.fromEntries(
    [...block.matchAll(/static let (\w+) =\s*"([^"]+)"/g)].map((m) => [m[1]!, m[2]!]),
  );

  it('matches the list for translators in src/i18n/widgets.ts', () => {
    expect(swiftStrings).toEqual(widgetStrings.native);
  });

  it('falls back to the same words the app would send', () => {
    expect(widgetStrings.native.countCaption).toBe(widgetStrings.countCaption(2, 'imperial'));
    expect(widgetStrings.native.noCount).toBe(widgetStrings.noCount);
    expect(widgetStrings.native.routeHome).toBe(widgetStrings.routeHome);
    expect(widgetStrings.native.drive).toBe(widgetStrings.drive);
  });

  it('has no other wording: every other string in the file is a key, a symbol or a link', () => {
    const outside = widgetSwift.replace(block, '').replace(/^\s*\/\/.*$/gm, '');
    const literals = [...outside.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]!);
    const allowed =
      /^(sightroute:\/\/[\w/-]+|SightrouteAppGroup|SightrouteNearby|snapshot|[a-z]+(\.[a-z]+)*|\w+|\\\(\$0\)|–|\\\(count\) \\\(snapshot\.countCaption\))$/;
    expect(literals.filter((literal) => !allowed.test(literal))).toEqual([]);
  });
});
