import type { Place } from '@sightroute/core';

import { shortcutsStrings } from '../i18n/shortcuts';

/**
 * What a link into the app can ask for. Siri, the Shortcuts app and the widgets all open one of
 * these; the routes `src/app/shortcut/[action].tsx` and `src/app/drive.tsx` carry them out.
 */
export const SHORTCUT_ACTIONS = [
  'privacy-home',
  'privacy-work',
  'drive',
  'cameras-nearby',
] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];

const SCHEME = 'sightroute://';

function isShortcutAction(value: string | undefined): value is ShortcutAction {
  return (SHORTCUT_ACTIONS as readonly string[]).includes(value ?? '');
}

/** `sightroute://shortcut/privacy-home`. */
export function shortcutLink(action: ShortcutAction): string {
  return `${SCHEME}shortcut/${action}`;
}

/** The route in the app that carries the action out. */
export function shortcutHref(action: ShortcutAction): `/shortcut/${ShortcutAction}` {
  return `/shortcut/${action}`;
}

/**
 * The action a link asks for: `sightroute://shortcut/<action>`, or `sightroute://drive` for
 * short. Null for any other link, so nothing outside this list can be triggered from a link.
 */
export function parseShortcutLink(url: string): ShortcutAction | null {
  if (!url.toLowerCase().startsWith(SCHEME)) return null;
  const path = url.slice(SCHEME.length).split(/[?#]/)[0] ?? '';
  const parts = path
    .toLowerCase()
    .split('/')
    .filter((part) => part !== '');
  if (parts.length === 1 && parts[0] === 'drive') return 'drive';
  if (parts.length === 2 && parts[0] === 'shortcut' && isShortcutAction(parts[1])) return parts[1];
  return null;
}

export interface ShortcutMessage {
  title: string;
  body: string;
}

export type ShortcutOutcome =
  /** Open the route preview to this place, with Privacy route on. */
  | { kind: 'route'; destination: Place }
  /** Start Drive: camera alerts with no route. */
  | { kind: 'drive' }
  /** Show the map around the driver. */
  | { kind: 'map' }
  /** Nothing can be done yet: say why, on the search screen or on the screen already open. */
  | { kind: 'explain'; message: ShortcutMessage; goTo: 'search' | 'back' }
  /** A trip is running and already shows what was asked for: return to it. */
  | { kind: 'back' }
  /** Not an action this version knows: just open the map. */
  | { kind: 'home' };

export interface ShortcutState {
  home?: Place;
  work?: Place;
  /** A trip or Drive is running, on the phone or in the car. */
  tripActive: boolean;
}

/** Decides what an action does right now. Pure: the screen that asks carries it out. */
export function resolveShortcut(action: string | undefined, state: ShortcutState): ShortcutOutcome {
  if (!isShortcutAction(action)) return { kind: 'home' };
  if (action === 'drive' || action === 'cameras-nearby') {
    if (state.tripActive) return { kind: 'back' };
    return action === 'drive' ? { kind: 'drive' } : { kind: 'map' };
  }
  // A route: never under a trip that is running, which would change its destination mid-drive.
  if (state.tripActive) {
    return { kind: 'explain', message: shortcutsStrings.tripRunning, goTo: 'back' };
  }
  const destination = action === 'privacy-home' ? state.home : state.work;
  if (destination) return { kind: 'route', destination };
  return {
    kind: 'explain',
    message: action === 'privacy-home' ? shortcutsStrings.homeNotSet : shortcutsStrings.workNotSet,
    goTo: 'search',
  };
}
