import { create } from 'zustand';

import type { ActiveAlert } from '../alerts/useCameraAlerts';
import type { SpeedReadout } from './speedReadout';
import type { Navigation } from './useNavigation';

/** Which display runs the trip: the phone's trip screen, or the CarPlay map. */
export type TripHost = 'phone' | 'carplay';

/**
 * The running trip, as its host sees it after the latest fix. The other display draws from this
 * and acts through it, so there is one navigation session, one location stream and one voice,
 * however many screens show the trip.
 */
export interface TripView {
  host: TripHost;
  mode: 'route' | 'drive';
  nav: Navigation;
  /** The camera being alerted, with its live distance. */
  alert: ActiveAlert | null;
  muted: boolean;
  setMuted(muted: boolean): void;
  dismissAlert(): void;
  /** The speed limit sign's numbers; absent from hosts that don't work them out. */
  speed?: SpeedReadout;
}

export interface TripHubState {
  /** The running trip; null when there is none. */
  view: TripView | null;
  /**
   * Set while a trip started from CarPlay is hosted by the CarPlay map. `id` changes with every
   * such trip. The phone shows that trip instead of starting its own.
   */
  carTrip: { id: number } | null;
  publish(view: TripView): void;
  /** Called by a host when it goes away. Another host's trip is left alone. */
  retract(host: TripHost): void;
  startCarTrip(): void;
  endCarTrip(): void;
}

let nextCarTripId = 1;

/**
 * Where the phone and CarPlay meet during a trip. In-memory only, like the trip itself.
 *
 * - A trip started on the phone is hosted by the phone's trip screen, which publishes it here;
 *   CarPlay shows guidance from it.
 * - A trip started in the car is hosted by the CarPlay map (it must also work when the phone app
 *   was never opened), which publishes it here; the phone's trip screen shows it.
 * - Ending it on either display ends it on both: both call `view.nav.end()`.
 */
export const useTripHub = create<TripHubState>((set) => ({
  view: null,
  carTrip: null,
  publish: (view) => set({ view }),
  retract: (host) => set((s) => (s.view?.host === host ? { view: null } : s)),
  startCarTrip: () => set({ carTrip: { id: nextCarTripId++ } }),
  endCarTrip: () => set((s) => (s.carTrip ? { carTrip: null } : s)),
}));
