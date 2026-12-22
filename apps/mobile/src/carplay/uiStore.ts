import type { LatLng, Place, ScoredRoute } from '@sightroute/core';
import { create } from 'zustand';

import type { CarPlayColorScheme, CarPlayLayout } from '../../modules/carplay';
import type { LocationAccess } from '../nav/locationRequest';

/** A one-off map movement asked for from the car's controls. `seq` makes each one distinct. */
export interface CarPlayMapMove {
  seq: number;
  /** `step`: a pan button, dx and dy are -1, 0 or 1. `drag`: a touch drag, in points. */
  kind: 'step' | 'drag';
  dx: number;
  dy: number;
}

export interface CarPlayRoutePreview {
  routes: ScoredRoute[];
  selectedId?: string;
  destination: Place;
}

export const MIN_ZOOM_OFFSET = -5;
export const MAX_ZOOM_OFFSET = 3;
/** From the whole country (no position to center on) down to a neighborhood. */
export const OVERVIEW_MAX_ZOOM_OFFSET = 12;

export interface CarPlayUiState {
  connected: boolean;
  /** Light or dark as the car asks, which can differ from the phone. */
  scheme: CarPlayColorScheme;
  layout: CarPlayLayout | null;
  /** True: the map follows the car. False: the driver is looking around. */
  following: boolean;
  /** Zoom levels added to the map's usual zoom by the zoom buttons. */
  zoomOffset: number;
  /** The routes being offered, while a trip preview is up. */
  preview: CarPlayRoutePreview | null;
  move: CarPlayMapMove | null;
  /** Location access as last read; `null` until then. The map starts following once granted. */
  locationAccess: LocationAccess | null;
  /** A place picked while location is off: the map shows it in place of the car's surroundings. */
  place: LatLng | null;
  /** True while the map has nowhere to center (no position, no place): the whole country. */
  overview: boolean;
  setOverview(overview: boolean): void;
  zoomBy(delta: number): void;
  pan(kind: CarPlayMapMove['kind'], dx: number, dy: number): void;
  recenter(): void;
}

/**
 * What the CarPlay map draws besides the trip. Written by the CarPlay controller from the car's
 * buttons and templates; read by the map. The map has no controls of its own: CarPlay puts
 * template buttons over it.
 */
export const useCarPlayUi = create<CarPlayUiState>((set) => ({
  connected: false,
  scheme: 'dark',
  layout: null,
  following: true,
  zoomOffset: 0,
  preview: null,
  move: null,
  locationAccess: null,
  place: null,
  overview: false,
  // The offset counts from the map's usual zoom, which jumps when a position first arrives. A
  // driver who is looking around keeps the view they have.
  setOverview: (overview) =>
    set((s) =>
      s.overview === overview ? s : { overview, zoomOffset: s.following ? 0 : s.zoomOffset },
    ),
  zoomBy: (delta) =>
    set((s) => {
      const next = s.zoomOffset + delta;
      const min = s.overview ? 0 : MIN_ZOOM_OFFSET;
      const max = s.overview ? OVERVIEW_MAX_ZOOM_OFFSET : MAX_ZOOM_OFFSET;
      // An offset left outside the range (by `overview` changing) never moves the wrong way.
      return {
        zoomOffset:
          delta > 0
            ? Math.min(next, Math.max(max, s.zoomOffset))
            : Math.max(next, Math.min(min, s.zoomOffset)),
      };
    }),
  pan: (kind, dx, dy) =>
    set((s) => ({ following: false, move: { seq: (s.move?.seq ?? 0) + 1, kind, dx, dy } })),
  recenter: () => set({ following: true, zoomOffset: 0, place: null }),
}));
