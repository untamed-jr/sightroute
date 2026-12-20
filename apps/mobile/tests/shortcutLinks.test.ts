import { describe, expect, it } from '@jest/globals';
import type { Place } from '@sightroute/core';

import { shortcutsStrings } from '../src/i18n/shortcuts';
import {
  parseShortcutLink,
  resolveShortcut,
  SHORTCUT_ACTIONS,
  shortcutHref,
  shortcutLink,
} from '../src/shortcuts/links';

const HOME: Place = { id: 'h', name: 'Home', label: '1 Main St', lat: 37.7749, lon: -122.4194 };
const WORK: Place = { id: 'w', name: 'Office', label: '2 Market St', lat: 37.79, lon: -122.4 };
const idle = { home: HOME, work: WORK, tripActive: false };

describe('parseShortcutLink', () => {
  it('reads the links Siri, Shortcuts and the widgets open', () => {
    expect(parseShortcutLink('sightroute://shortcut/privacy-home')).toBe('privacy-home');
    expect(parseShortcutLink('sightroute://shortcut/privacy-work')).toBe('privacy-work');
    expect(parseShortcutLink('sightroute://shortcut/cameras-nearby')).toBe('cameras-nearby');
    expect(parseShortcutLink('sightroute://shortcut/drive')).toBe('drive');
    expect(parseShortcutLink('sightroute://drive')).toBe('drive');
  });

  it('tolerates an extra slash, a trailing slash and a query', () => {
    expect(parseShortcutLink('sightroute:///shortcut/privacy-home/')).toBe('privacy-home');
    expect(parseShortcutLink('sightroute://drive?from=widget')).toBe('drive');
    expect(parseShortcutLink('SIGHTROUTE://Drive')).toBe('drive');
  });

  it('ignores everything else', () => {
    expect(parseShortcutLink('sightroute://shortcut/delete-everything')).toBeNull();
    expect(parseShortcutLink('sightroute://shortcut')).toBeNull();
    expect(parseShortcutLink('sightroute://settings')).toBeNull();
    expect(parseShortcutLink('https://sightroute.app/shortcut/drive')).toBeNull();
    expect(parseShortcutLink('other://drive')).toBeNull();
    expect(parseShortcutLink('')).toBeNull();
  });

  it('round-trips every action through its link', () => {
    for (const action of SHORTCUT_ACTIONS) {
      expect(parseShortcutLink(shortcutLink(action))).toBe(action);
      expect(shortcutHref(action)).toBe(`/shortcut/${action}`);
    }
  });
});

describe('resolveShortcut', () => {
  it('plans a route to Home or Work when it is saved', () => {
    expect(resolveShortcut('privacy-home', idle)).toEqual({ kind: 'route', destination: HOME });
    expect(resolveShortcut('privacy-work', idle)).toEqual({ kind: 'route', destination: WORK });
  });

  it('says how to set Home or Work when it is not saved, and opens search', () => {
    expect(resolveShortcut('privacy-home', { tripActive: false, work: WORK })).toEqual({
      kind: 'explain',
      message: shortcutsStrings.homeNotSet,
      goTo: 'search',
    });
    expect(resolveShortcut('privacy-work', { tripActive: false, home: HOME })).toEqual({
      kind: 'explain',
      message: shortcutsStrings.workNotSet,
      goTo: 'search',
    });
  });

  it('starts Drive and shows the map', () => {
    expect(resolveShortcut('drive', idle)).toEqual({ kind: 'drive' });
    expect(resolveShortcut('cameras-nearby', idle)).toEqual({ kind: 'map' });
  });

  it('never replaces a trip that is running', () => {
    const busy = { ...idle, tripActive: true };
    for (const action of ['privacy-home', 'privacy-work'] as const) {
      expect(resolveShortcut(action, busy)).toEqual({
        kind: 'explain',
        message: shortcutsStrings.tripRunning,
        goTo: 'back',
      });
    }
    // Already driving: the trip screen is the answer.
    expect(resolveShortcut('drive', busy)).toEqual({ kind: 'back' });
    expect(resolveShortcut('cameras-nearby', busy)).toEqual({ kind: 'back' });
  });

  it('opens the map for an action it does not know', () => {
    expect(resolveShortcut('nope', idle)).toEqual({ kind: 'home' });
    expect(resolveShortcut(undefined, idle)).toEqual({ kind: 'home' });
  });

  it('tells the driver what to do in plain words', () => {
    expect(shortcutsStrings.homeNotSet.body).toMatch(/Set as Home/);
    expect(shortcutsStrings.workNotSet.body).toMatch(/Set as Work/);
  });
});
