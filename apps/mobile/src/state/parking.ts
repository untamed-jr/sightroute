import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Place } from '@sightroute/core';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { reportStrings } from '../i18n/report';

export const PARKING_STORAGE_KEY = 'sightroute.parking.v1';
/** A saved spot clears itself after this long. */
export const PARKING_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_PARKING_NOTE = 80;

export interface ParkingSpot {
  lat: number;
  lon: number;
  /** Epoch milliseconds when it was saved. */
  savedAt: number;
  note?: string;
}

export interface ParkingData {
  spot?: ParkingSpot;
}

export interface ParkingState extends ParkingData {
  /** Replaces any earlier spot: there is only ever one. */
  save: (spot: { lat: number; lon: number; note?: string }, now?: number) => void;
  clear: () => void;
  /** Drops the spot if it is older than 7 days. */
  prune: (now?: number) => void;
}

export function isExpired(spot: ParkingSpot, now: number): boolean {
  return now - spot.savedAt >= PARKING_TTL_MS || spot.savedAt > now + 60_000;
}

/** The spot to show now, or undefined when none is saved or it has expired. */
export function activeSpot(spot: ParkingSpot | undefined, now: number): ParkingSpot | undefined {
  return spot && !isExpired(spot, now) ? spot : undefined;
}

export function cleanParkingNote(raw: string | undefined): string | undefined {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_PARKING_NOTE);
  return text || undefined;
}

/** The spot as a destination for the normal route preview. */
export function spotToPlace(spot: ParkingSpot): Place {
  return {
    id: `parking-${spot.savedAt}`,
    name: reportStrings.parking.placeName,
    label: reportStrings.parking.placeLabel(spot.note),
    lat: spot.lat,
    lon: spot.lon,
    category: 'parking',
  };
}

export function sanitizeParking(stored: unknown, now: number = Date.now()): Partial<ParkingData> {
  if (typeof stored !== 'object' || stored === null) return {};
  const raw = (stored as Record<string, unknown>).spot;
  if (typeof raw !== 'object' || raw === null) return {};
  const s = raw as Record<string, unknown>;
  if (
    typeof s.lat !== 'number' ||
    typeof s.lon !== 'number' ||
    typeof s.savedAt !== 'number' ||
    !Number.isFinite(s.lat + s.lon + s.savedAt)
  ) {
    return {};
  }
  const spot: ParkingSpot = {
    lat: s.lat,
    lon: s.lon,
    savedAt: s.savedAt,
    note: typeof s.note === 'string' ? cleanParkingNote(s.note) : undefined,
  };
  return isExpired(spot, now) ? {} : { spot };
}

function hasStoredSpot(stored: unknown): boolean {
  return typeof stored === 'object' && stored !== null && (stored as ParkingData).spot != null;
}

let droppedOnLoad = false;

export const useParking = create<ParkingState>()(
  persist(
    (setState, getState) => ({
      spot: undefined,
      save: ({ lat, lon, note }, now = Date.now()) =>
        setState({ spot: { lat, lon, savedAt: now, note: cleanParkingNote(note) } }),
      clear: () => setState({ spot: undefined }),
      prune: (now = Date.now()) => {
        const spot = getState().spot;
        if (spot && isExpired(spot, now)) setState({ spot: undefined });
      },
    }),
    {
      name: PARKING_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ spot }): ParkingData => ({ spot }),
      merge: (persisted, current) => {
        const kept = sanitizeParking(persisted);
        droppedOnLoad = hasStoredSpot(persisted) && !kept.spot;
        return { ...current, ...kept };
      },
      // A spot dropped on load (expired or malformed) is only gone from memory: write the
      // empty state back so its coordinates leave the device too.
      onRehydrateStorage: () => (state) => {
        if (droppedOnLoad) state?.clear();
        droppedOnLoad = false;
      },
    },
  ),
);
