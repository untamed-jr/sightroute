import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Place } from '@sightroute/core';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const PLACES_STORAGE_KEY = 'sightroute.places.v1';
export const MAX_RECENTS = 20;

export interface PlacesData {
  recents: Place[];
  home?: Place;
  work?: Place;
}

export interface PlacesState extends PlacesData {
  /** Adds a place to the front of recents, removing any earlier copy, keeping at most 20. */
  addRecent: (place: Place) => void;
  setHome: (place: Place | undefined) => void;
  setWork: (place: Place | undefined) => void;
  /** Clears recent searches, Home and Work. */
  clearAll: () => void;
}

function isPlace(value: unknown): value is Place {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.label === 'string' &&
    typeof p.lat === 'number' &&
    typeof p.lon === 'number'
  );
}

export function sanitizePlaces(stored: unknown): Partial<PlacesData> {
  if (typeof stored !== 'object' || stored === null) return {};
  const s = stored as Record<string, unknown>;
  const out: Partial<PlacesData> = {};
  if (Array.isArray(s.recents)) out.recents = s.recents.filter(isPlace).slice(0, MAX_RECENTS);
  if (isPlace(s.home)) out.home = s.home;
  if (isPlace(s.work)) out.work = s.work;
  return out;
}

/**
 * Whether the first read of stored places has finished, successfully or not (zustand's own
 * `hasHydrated()` stays false if storage throws). A link that opens the app must wait for it:
 * before then Home and Work look unset.
 */
const useHydrationStatus = create<{ settled: boolean }>(() => ({ settled: false }));

export const usePlaces = create<PlacesState>()(
  persist(
    (setState) => ({
      recents: [],
      home: undefined,
      work: undefined,
      addRecent: (place) =>
        setState((state) => ({
          recents: [place, ...state.recents.filter((p) => p.id !== place.id)].slice(0, MAX_RECENTS),
        })),
      setHome: (place) => setState({ home: place }),
      setWork: (place) => setState({ work: place }),
      clearAll: () => setState({ recents: [], home: undefined, work: undefined }),
    }),
    {
      name: PLACES_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ recents, home, work }): PlacesData => ({ recents, home, work }),
      merge: (persisted, current) => ({ ...current, ...sanitizePlaces(persisted) }),
      onRehydrateStorage: () => () => useHydrationStatus.setState({ settled: true }),
    },
  ),
);

/** True once stored places have been read (or reading failed and there are none). */
export function usePlacesHydrated(): boolean {
  return useHydrationStatus((s) => s.settled);
}
