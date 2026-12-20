import { MAX_TRIP_STOPS, type Place, type PlannedRoutes, type ScoredRoute } from '@sightroute/core';
import { create } from 'zustand';

/**
 * The trip being planned or driven. In-memory only, never persisted: trips stay on the phone
 * and disappear when the app is closed.
 *
 * Who sets and clears what:
 * - `destination`: set by search (`setDestination`, which also drops any earlier plan and stops)
 *   and by shortcut links (`ShortcutRunner`, with `planOnTap` for a link from outside the app);
 *   cleared when the route preview closes, the trip ends or the driver arrives (`clear`).
 * - `stops`: up to `MAX_TRIP_STOPS` places to stop at on the way, in order. Added from search in
 *   "add a stop" mode, removed and reordered on the route preview (each change drops the plan);
 *   during navigation the stop just reached is dropped (`reachStop`), keeping the plan.
 * - `planned`, `selectedRouteId`, `privacy`: set by the route preview's Go (`setPlanned`,
 *   `selectRoute`) and by navigation after a reroute; cleared with the destination.
 * - `navigating`: owned by the navigation screen while it is mounted.
 * - `driving`: owned by the Drive screen while it is mounted (`setDriving`); `clear` leaves it.
 */
export interface TripState {
  destination?: Place;
  /** Stops before the destination, in the order they are visited. */
  stops: Place[];
  planned?: PlannedRoutes;
  selectedRouteId?: string;
  /** Whether the current plan was made with Privacy route on. */
  privacy: boolean;
  /** True while a navigation session is active. */
  navigating: boolean;
  /** True while Drive mode (alerts without a route) is active. */
  driving: boolean;
  /**
   * The destination came from a link opened from outside the app: the route preview plans
   * nothing (and sends nothing) until the driver taps Show routes.
   */
  planOnTap: boolean;
  setDestination(destination: Place | undefined, options?: { planOnTap?: boolean }): void;
  /** The driver tapped Show routes. */
  allowPlanning(): void;
  /**
   * Adds a stop after the others. False (and nothing changes) when the trip already has
   * `MAX_TRIP_STOPS` stops or the place is already a stop or the destination.
   */
  addStop(place: Place): boolean;
  removeStop(index: number): void;
  /** Moves the stop at `index` one place earlier (-1) or later (1), if there is room. */
  moveStop(index: number, delta: -1 | 1): void;
  /** Navigation reached the first stop: it is dropped, and the plan being driven kept. */
  reachStop(): void;
  setPlanned(planned: PlannedRoutes | undefined, privacy: boolean): void;
  selectRoute(id: string): void;
  setNavigating(navigating: boolean): void;
  setDriving(driving: boolean): void;
  /** Forgets the planned trip and ends navigation, back to a fresh start. Drive mode is separate. */
  clear(): void;
}

function samePlace(a: Place, b: Place): boolean {
  return a.id === b.id || (a.lat === b.lat && a.lon === b.lon);
}

const NO_STOPS: Place[] = [];

export const useTrip = create<TripState>((set, get) => ({
  stops: NO_STOPS,
  privacy: true,
  navigating: false,
  driving: false,
  planOnTap: false,
  setDestination: (destination, options) =>
    set({
      destination,
      stops: NO_STOPS,
      planned: undefined,
      selectedRouteId: undefined,
      planOnTap: options?.planOnTap ?? false,
    }),
  allowPlanning: () => set({ planOnTap: false }),
  addStop: (place) => {
    const { stops, destination } = get();
    if (stops.length >= MAX_TRIP_STOPS) return false;
    if (stops.some((s) => samePlace(s, place))) return false;
    if (destination && samePlace(destination, place)) return false;
    set({ stops: [...stops, place], planned: undefined, selectedRouteId: undefined });
    return true;
  },
  removeStop: (index) => {
    const { stops } = get();
    if (index < 0 || index >= stops.length) return;
    set({
      stops: stops.filter((_, i) => i !== index),
      planned: undefined,
      selectedRouteId: undefined,
    });
  },
  moveStop: (index, delta) => {
    const { stops } = get();
    const to = index + delta;
    if (index < 0 || index >= stops.length || to < 0 || to >= stops.length) return;
    const next = [...stops];
    [next[index], next[to]] = [next[to]!, next[index]!];
    set({ stops: next, planned: undefined, selectedRouteId: undefined });
  },
  reachStop: () => set((s) => (s.stops.length > 0 ? { stops: s.stops.slice(1) } : s)),
  setPlanned: (planned, privacy) =>
    set({ planned, privacy, selectedRouteId: planned?.recommendedId }),
  selectRoute: (selectedRouteId) => set({ selectedRouteId }),
  setNavigating: (navigating) => set({ navigating }),
  setDriving: (driving) => set({ driving }),
  clear: () =>
    set({
      destination: undefined,
      stops: NO_STOPS,
      planned: undefined,
      selectedRouteId: undefined,
      privacy: true,
      navigating: false,
      planOnTap: false,
    }),
}));

/** The selected route of the current plan, if any. */
export function selectedRoute(state: TripState): ScoredRoute | undefined {
  return state.planned?.routes.find((r) => r.id === state.selectedRouteId);
}

/** A stable key for a list of stops: which places, where, in order. Empty with no stops. */
export function stopsKey(stops: readonly Place[]): string {
  return stops.map((s) => `${s.id}@${s.lat},${s.lon}`).join(';');
}
