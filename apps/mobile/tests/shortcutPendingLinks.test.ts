import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import Constants from 'expo-constants';
import { AppState, type AppStateStatus } from 'react-native';

import { takeShortcutGrant } from '../src/shortcuts/links';
import {
  shortcutsBuilt,
  watchShortcutLinks,
  type ShortcutsNative,
} from '../src/shortcuts/useShortcutLinks';

jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: jest.fn() }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

function fakeNative(initial: string | null = null) {
  let pending = initial;
  let listener: (() => void) | undefined;
  const removed = jest.fn();
  const native: ShortcutsNative = {
    consumePendingLink: () => {
      const link = pending;
      pending = null;
      return link;
    },
    addListener: (_event, fn) => {
      listener = fn;
      return { remove: removed };
    },
  };
  return {
    native,
    removed,
    /** What the App Intent does: leave a link, then tell whoever listens. */
    deliver(link: string) {
      pending = link;
      listener?.();
    },
    leave(link: string) {
      pending = link;
    },
  };
}

describe('watchShortcutLinks', () => {
  let appStateListener: ((state: AppStateStatus) => void) | undefined;
  const removeAppState = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    appStateListener = undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, fn) => {
      appStateListener = fn as (state: AppStateStatus) => void;
      return { remove: removeAppState } as never;
    });
  });

  it('opens the link that started the app', () => {
    const open = jest.fn();
    watchShortcutLinks(fakeNative('sightroute://shortcut/privacy-home').native, open);
    expect(open).toHaveBeenCalledWith('/shortcut/privacy-home');
  });

  it('vouches for the link it opens: it came from Siri or Shortcuts, not a URL', () => {
    const open = jest.fn();
    watchShortcutLinks(fakeNative('sightroute://drive').native, open);
    expect(open).toHaveBeenCalledWith('/shortcut/drive');
    expect(takeShortcutGrant('drive')).toBe(true);
  });

  it('opens nothing when no link is waiting', () => {
    const open = jest.fn();
    watchShortcutLinks(fakeNative().native, open);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens a link that arrives while the app is running, once', () => {
    const open = jest.fn();
    const fake = fakeNative();
    watchShortcutLinks(fake.native, open);
    fake.deliver('sightroute://drive');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('/shortcut/drive');
    appStateListener?.('active');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('finds a link left while nothing was listening when the app comes forward', () => {
    const open = jest.fn();
    const fake = fakeNative();
    watchShortcutLinks(fake.native, open);
    fake.leave('sightroute://shortcut/cameras-nearby');
    appStateListener?.('background');
    expect(open).not.toHaveBeenCalled();
    appStateListener?.('active');
    expect(open).toHaveBeenCalledWith('/shortcut/cameras-nearby');
  });

  it('opens only links from the known list', () => {
    const open = jest.fn();
    const fake = fakeNative('sightroute://settings');
    watchShortcutLinks(fake.native, open);
    fake.deliver('https://example.com/shortcut/drive');
    expect(open).not.toHaveBeenCalled();
  });

  it('survives a native module that throws', () => {
    const open = jest.fn();
    const fake = fakeNative();
    fake.native.consumePendingLink = () => {
      throw new Error('gone');
    };
    expect(() => watchShortcutLinks(fake.native, open)).not.toThrow();
    expect(open).not.toHaveBeenCalled();
  });

  it('stops listening when asked', () => {
    const fake = fakeNative();
    const stop = watchShortcutLinks(fake.native, jest.fn());
    stop();
    expect(fake.removed).toHaveBeenCalled();
    expect(removeAppState).toHaveBeenCalled();
  });
});

describe('shortcutsBuilt', () => {
  const setExtra = (extra: Record<string, unknown>) => {
    (Constants as { expoConfig: { extra: Record<string, unknown> } }).expoConfig.extra = extra;
  };

  it('is true only in a build made with the Shortcuts flag', () => {
    setExtra({});
    expect(shortcutsBuilt()).toBe(false);
    setExtra({ shortcuts: 'true' });
    expect(shortcutsBuilt()).toBe(false);
    setExtra({ shortcuts: true });
    expect(shortcutsBuilt()).toBe(true);
  });
});
