import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { parsePackManifest, type Bbox, type PackManifest } from './manifest';

/** A pack on the phone: what the manifest said about it when it was downloaded and verified. */
export interface InstalledPack {
  id: string;
  code: string;
  name: string;
  version: string;
  sha256: string;
  bytes: number;
  bbox: Bbox;
}

export interface PackStoreData {
  installed: Record<string, InstalledPack>;
  /** The latest manifest read, kept so Settings can list states offline. */
  manifest: PackManifest | null;
  /** When the manifest was last asked for (ms since the epoch), successfully or not. */
  manifestCheckedAt: number;
}

export type PackJob = 'queued' | 'downloading';

export interface PackStoreState extends PackStoreData {
  /** Downloads waiting or running, by state id. Not stored. */
  jobs: Record<string, PackJob>;
  /** States whose last download failed (shown in Settings). Not stored. */
  failed: Record<string, true>;
  /** The relay has no packs (404: the bucket isn't set up) or can't be reached. Not stored. */
  unavailable: boolean;
}

export const PACK_STORE_KEY = 'sightroute.speedLimitPacks.v1';

const EMPTY: PackStoreData = { installed: {}, manifest: null, manifestCheckedAt: 0 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Keeps only well-formed stored values, so a corrupt blob can't break the app. */
export function sanitizePackStore(stored: unknown): Partial<PackStoreData> {
  if (!isRecord(stored)) return {};
  const out: Partial<PackStoreData> = {};
  if (typeof stored.manifestCheckedAt === 'number' && Number.isFinite(stored.manifestCheckedAt)) {
    out.manifestCheckedAt = stored.manifestCheckedAt;
  }
  if (isRecord(stored.manifest)) {
    // Stored in the parsed shape; read it back through the same checks.
    out.manifest = parsePackManifest({ manifestVersion: 1, ...stored.manifest });
  }
  if (isRecord(stored.installed)) {
    const installed: Record<string, InstalledPack> = {};
    for (const [id, value] of Object.entries(stored.installed)) {
      const entry = parsePackManifest({
        manifestVersion: 1,
        generatedAt: '',
        states: [{ format: 1, gzipBytes: 0, ...(isRecord(value) ? value : {}) }],
      })?.states[0];
      if (entry && entry.id === id) {
        const { id: _id, code, name, version, sha256, bytes, bbox } = entry;
        installed[id] = { id, code, name, version, sha256, bytes, bbox };
      }
    }
    out.installed = installed;
  }
  return out;
}

export const usePackStore = create<PackStoreState>()(
  persist((): PackStoreState => ({ ...EMPTY, jobs: {}, failed: {}, unavailable: false }), {
    name: PACK_STORE_KEY,
    version: 1,
    storage: createJSONStorage(() => AsyncStorage),
    partialize: ({ installed, manifest, manifestCheckedAt }) => ({
      installed,
      manifest,
      manifestCheckedAt,
    }),
    merge: (persisted, current) => ({ ...current, ...sanitizePackStore(persisted) }),
  }),
);

/** Bytes used by the packs on the phone. */
export function installedBytes(installed: Record<string, InstalledPack>): number {
  return Object.values(installed).reduce((sum, p) => sum + p.bytes, 0);
}
