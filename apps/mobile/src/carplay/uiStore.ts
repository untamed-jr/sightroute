import type { Place, ScoredRoute } from '@sightroute/core';
import { create } from 'zustand';

import type { CarPlayColorScheme, CarPlayLayout } from '../../modules/carplay';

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
  zoomBy: (delta) =>
    set((s) => ({
      zoomOffset: Math.min(MAX_ZOOM_OFFSET, Math.max(MIN_ZOOM_OFFSET, s.zoomOffset + delta)),
    })),
  pan: (kind, dx, dy) =>
    set((s) => ({ following: false, move: { seq: (s.move?.seq ?? 0) + 1, kind, dx, dy } })),
  recenter: () => set({ following: true, zoomOffset: 0 }),
}));
