import { describe, expect, it } from '@jest/globals';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import withShortcuts from '../plugins/withShortcuts.cjs';
import { shortcutsStrings } from '../src/i18n/shortcuts';
import { parseShortcutLink, SHORTCUT_ACTIONS } from '../src/shortcuts/links';

const APP = join(__dirname, '..');
const MODULE_DIR = join(APP, 'modules', 'shortcuts');

function read(...parts: string[]): string {
  return readFileSync(join(...parts), 'utf8');
}

const intentsSwift = read(APP, withShortcuts.APP_SHORTCUTS_SOURCE);

/** Each `struct …Intent: AppIntent { … }` in the Swift file: its title and the link it leaves. */
const intents = [...intentsSwift.matchAll(/struct (\w+): AppIntent \{([\s\S]*?)\n\}/g)].map(
  (m) => ({
    name: m[1]!,
    title: /static let title: LocalizedStringResource = "([^"]+)"/.exec(m[2]!)?.[1],
    opensApp: /static let openAppWhenRun = true/.test(m[2]!),
    link: /ShortcutLinks\.deliver\("([^"]+)"\)/.exec(m[2]!)?.[1],
  }),
);

/** Each `AppShortcut(…)` the provider lists: its intent, phrases and short title. */
const shortcuts = [...intentsSwift.matchAll(/AppShortcut\(([\s\S]*?)\n {4}\)/g)].map((m) => ({
  intent: /intent: (\w+)\(\)/.exec(m[1]!)?.[1],
  phrases: [...(/phrases: \[([\s\S]*?)\]/.exec(m[1]!)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map(
    (p) => p[1]!,
  ),
  shortTitle: /shortTitle: "([^"]+)"/.exec(m[1]!)?.[1],
}));

describe('Shortcuts config plugin', () => {
  it('copies the App Intents file that is in the repository into the app target', () => {
    expect(withShortcuts.APP_SHORTCUTS_FILE).toBe('SightrouteAppShortcuts.swift');
    expect(existsSync(join(APP, withShortcuts.APP_SHORTCUTS_SOURCE))).toBe(true);
  });

  it('adds no entitlement, no Info.plist key and no target, so signing does not change', () => {
    const plugin = read(APP, 'plugins', 'withShortcuts.cjs');
    const code = plugin.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code).not.toMatch(/withEntitlementsPlist|withInfoPlist|apple-targets/);
    // Siri permission belongs to the old SiriKit; App Shortcuts do not ask for it.
    expect(intentsSwift).not.toMatch(/INPreferences|requestSiriAuthorization/);
  });
});

describe('App Intents', () => {
  it('has one intent for each thing a link can ask for', () => {
    expect(intents).toHaveLength(SHORTCUT_ACTIONS.length);
    const actions = intents.map((intent) => parseShortcutLink(intent.link ?? ''));
    expect([...actions].sort()).toEqual([...SHORTCUT_ACTIONS].sort());
  });

  it('opens the app for every intent: none does its work in the background', () => {
    for (const intent of intents) expect(intent.opensApp).toBe(true);
  });

  it('lists every intent as an App Shortcut, so Siri knows it without setup', () => {
    expect(shortcuts.map((s) => s.intent).sort()).toEqual(intents.map((i) => i.name).sort());
    // iOS allows an app ten.
    expect(shortcuts.length).toBeLessThanOrEqual(10);
  });

  it('names the app in every Siri phrase, which iOS requires', () => {
    const phrases = shortcuts.flatMap((s) => s.phrases);
    expect(phrases.length).toBeGreaterThanOrEqual(shortcuts.length);
    for (const phrase of phrases) expect(phrase).toContain('\\(.applicationName)');
    expect(new Set(phrases).size).toBe(phrases.length);
  });

  it('uses the wording listed for translators in src/i18n/shortcuts.ts', () => {
    const native = shortcutsStrings.native;
    const expected: Record<string, { title: string; phrases: string[] }> = {
      'privacy-home': native.privacyHome,
      'privacy-work': native.privacyWork,
      drive: native.drive,
      'cameras-nearby': native.camerasNearby,
    };
    for (const intent of intents) {
      const action = parseShortcutLink(intent.link ?? '');
      const wording = expected[action ?? ''];
      const shortcut = shortcuts.find((s) => s.intent === intent.name);
      expect(intent.title).toBe(wording?.title);
      expect(shortcut?.shortTitle).toBe(wording?.title);
      expect(shortcut?.phrases.map((p) => p.replace('\\(.applicationName)', '$APP'))).toEqual(
        wording?.phrases,
      );
    }
  });

  it('says the phrases the feature was asked for', () => {
    const spoken = shortcuts.flatMap((s) =>
      s.phrases.map((p) => p.replace('\\(.applicationName)', 'Sightroute')),
    );
    expect(spoken).toEqual(
      expect.arrayContaining([
        'Privacy route home with Sightroute',
        'Privacy route to work with Sightroute',
        'Drive with Sightroute',
        'Show cameras near me with Sightroute',
      ]),
    );
  });

  it('keeps all its wording in the one file: no other Swift in the module has any', () => {
    for (const file of ['ShortcutLinks.swift', 'ShortcutsModule.swift']) {
      expect(read(MODULE_DIR, 'ios', file)).not.toMatch(/LocalizedStringResource|AppShortcut\(/);
    }
  });
});

describe('Shortcuts native module', () => {
  it('is known to JavaScript by the name Swift gives it, with the event JavaScript listens for', () => {
    const swift = read(MODULE_DIR, 'ios', 'ShortcutsModule.swift');
    const ts = read(MODULE_DIR, 'src', 'ShortcutsModule.ts');
    expect(swift).toContain('Name("SightrouteShortcuts")');
    expect(ts).toContain(
      "requireOptionalNativeModule<ShortcutsNativeModule>('SightrouteShortcuts')",
    );
    expect(swift).toContain('Events("onLink")');
    expect(swift).toContain('Function("consumePendingLink")');
    expect(read(APP, 'src', 'shortcuts', 'useShortcutLinks.ts')).toContain("addListener('onLink'");
  });

  it('keeps the link in memory only: nothing is stored or sent', () => {
    const swift = read(MODULE_DIR, 'ios', 'ShortcutLinks.swift');
    expect(swift).not.toMatch(/UserDefaults|FileManager|URLSession|Keychain/);
  });

  it('is linked by the pod the app target imports', () => {
    expect(read(MODULE_DIR, 'ios', 'SightrouteShortcuts.podspec')).toContain(
      "s.name           = 'SightrouteShortcuts'",
    );
    expect(intentsSwift).toContain('internal import SightrouteShortcuts');
    const appTarget = /deploymentTarget: '([\d.]+)'/.exec(read(APP, 'app.config.ts'))?.[1];
    expect(read(MODULE_DIR, 'ios', 'SightrouteShortcuts.podspec')).toContain(
      `:ios => '${appTarget}'`,
    );
  });
});
