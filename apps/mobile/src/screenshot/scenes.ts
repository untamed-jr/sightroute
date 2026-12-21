import type { Place } from '@sightroute/core';

import type { Language } from '../i18n/language';

/**
 * The App Store screenshots, in store order. Each is a real screen of the app with real data;
 * a scene only sets up where the app starts (theme, language, which screen, what is selected),
 * the same way a driver would get there with a few taps. Captions live with the framing script
 * (`tools/store-screenshots/src/shots.ts`).
 */
export const SCREENSHOT_SCENES = [
  'map',
  'camera',
  'search',
  'route',
  'navigate',
  'drive',
  'heatmap',
  'privacy',
] as const;
export type ScreenshotScene = (typeof SCREENSHOT_SCENES)[number];

export function isScreenshotScene(value: unknown): value is ScreenshotScene {
  return (SCREENSHOT_SCENES as readonly unknown[]).includes(value);
}

/**
 * A public landmark, never a home or workplace: the route and navigation shots drive here.
 * Overridden per run with `?to=<lat>,<lon>&name=<name>`.
 */
export const DEFAULT_DESTINATION: Place = Object.freeze({
  id: 'screenshot-destination',
  name: 'Palace of Fine Arts',
  label: 'Palace of Fine Arts, San Francisco, CA',
  lat: 37.8029,
  lon: -122.4484,
});

/** What the search shot types. A civic place, so no business's name is the subject. */
export const DEFAULT_QUERY = 'library';

/**
 * Zoom of the heat-map shot: the whole metro area, below `HEAT_FADE.start`
 * (src/map/cameraFeatures.ts), where the heat map is fully drawn and the pins are not.
 */
export const HEATMAP_ZOOM = 8.75;

export interface SceneParams {
  language: Language;
  destination: Place;
  query: string;
}

/** Where the app goes once a scene is set up, and what that screen is asked to show. */
export interface ScenePlan {
  theme: 'light' | 'dark';
  language: Language;
  mapHeatmap: boolean;
  /** The screen to open. */
  href: '/' | '/search' | '/route' | '/settings' | '/navigate';
  /** Route params for `href`. */
  params?: Record<string, string>;
  /** Asked of the home map once it has the driver's position. */
  map?: { selectCamera?: boolean; zoom?: number };
  /** The route preview's destination (Privacy route on). */
  destination?: Place;
  /** The route preview starts the recommended route as soon as it is planned, as Go does. */
  autoGo?: boolean;
  /** Typed into search. */
  query?: string;
  /** Settings opens scrolled to the end, on "Your data". */
  settingsAtEnd?: boolean;
}

export function planScene(scene: ScreenshotScene, params: SceneParams): ScenePlan {
  const base = { language: params.language, mapHeatmap: false } as const;
  switch (scene) {
    case 'map':
      return { ...base, theme: 'light', href: '/' };
    case 'camera':
      return { ...base, theme: 'light', href: '/', map: { selectCamera: true } };
    case 'search':
      return { ...base, theme: 'light', href: '/search', query: params.query };
    case 'route':
      return {
        ...base,
        theme: 'light',
        href: '/route',
        params: { privacy: '1' },
        destination: params.destination,
      };
    case 'navigate':
      return {
        ...base,
        theme: 'dark',
        href: '/route',
        params: { privacy: '1' },
        destination: params.destination,
        autoGo: true,
      };
    case 'drive':
      return { ...base, theme: 'dark', href: '/navigate', params: { mode: 'drive' } };
    case 'heatmap':
      return { ...base, theme: 'dark', mapHeatmap: true, href: '/', map: { zoom: HEATMAP_ZOOM } };
    case 'privacy':
      // Settings' data section ("Everything here is saved only on this phone"). Not About: its
      // "Free forever" would put a price claim in a store screenshot.
      return { ...base, theme: 'light', href: '/settings', settingsAtEnd: true };
  }
}

const COORDS = /^(-?\d{1,2}(?:\.\d{1,7})?),(-?\d{1,3}(?:\.\d{1,7})?)$/;
/** Letters, digits, spaces and a little punctuation, so nothing odd reaches the screen. */
const TEXT = /^[\p{L}\p{N} .,'&-]{1,60}$/u;

function safeText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return TEXT.test(trimmed) ? trimmed : undefined;
}

function coords(value: unknown): { lat: number; lon: number } | undefined {
  if (typeof value !== 'string') return undefined;
  const m = COORDS.exec(value.trim());
  if (!m) return undefined;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return { lat, lon };
}

/** A scene's options from its link (`lang`, `to`, `name`, `q`); anything invalid is ignored. */
export function parseSceneParams(raw: Record<string, unknown>): SceneParams {
  const language: Language = raw.lang === 'es' ? 'es' : 'en';
  const to = coords(raw.to);
  const name = safeText(raw.name);
  const destination: Place = to
    ? {
        id: 'screenshot-destination',
        name: name ?? DEFAULT_DESTINATION.name,
        label: name ?? DEFAULT_DESTINATION.label,
        lat: to.lat,
        lon: to.lon,
      }
    : { ...DEFAULT_DESTINATION };
  return { language, destination, query: safeText(raw.q) ?? DEFAULT_QUERY };
}

const SCHEME = 'sightroute://';
const PARAM_KEYS = ['lang', 'to', 'name', 'q'] as const;

/**
 * The in-app route for `sightroute://screenshot/<scene>[?lang=es&to=..&name=..&q=..]` (or the
 * same path without the scheme), keeping only valid options. Null for anything else. Only
 * called when screenshot mode is on (`externalLinkPath`).
 */
export function screenshotLinkPath(url: string): string | null {
  let rest: string;
  if (url.toLowerCase().startsWith(SCHEME)) rest = url.slice(SCHEME.length);
  else if (url.startsWith('/')) rest = url.slice(1);
  else return null;
  const [path = '', query = ''] = rest.split('#')[0]!.split('?');
  const parts = path.split('/').filter((p) => p !== '');
  if (parts.length !== 2 || parts[0]!.toLowerCase() !== 'screenshot') return null;
  const scene = parts[1]!.toLowerCase();
  if (!isScreenshotScene(scene)) return null;

  const raw: Record<string, string> = {};
  for (const pair of query.split('&')) {
    const [key, value = ''] = pair.split('=');
    if (!key || !(PARAM_KEYS as readonly string[]).includes(key)) continue;
    try {
      raw[key] = decodeURIComponent(value.replace(/\+/g, ' '));
    } catch {
      // A malformed escape: drop the option.
    }
  }
  const kept: string[] = [];
  if (raw.lang === 'es' || raw.lang === 'en') kept.push(`lang=${raw.lang}`);
  if (coords(raw.to)) kept.push(`to=${encodeURIComponent(raw.to!.trim())}`);
  const name = safeText(raw.name);
  if (name) kept.push(`name=${encodeURIComponent(name)}`);
  const q = safeText(raw.q);
  if (q) kept.push(`q=${encodeURIComponent(q)}`);
  return `/screenshot/${scene}${kept.length > 0 ? `?${kept.join('&')}` : ''}`;
}
