import { decodeDataset, type Camera, type CompactDataset } from '@sightroute/core';
import { Asset } from 'expo-asset';
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';

import { BUNDLED_MANIFEST, bundledSnapshotModule } from './bundledSnapshot';
import { parseManifest, type DatasetManifest } from './manifest';

export type CameraDataSource = 'download' | 'cache' | 'bundled';

export interface LoadedCameras {
  /** ISO timestamp of the dataset build. */
  generatedAt: string;
  cameras: Camera[];
  source: CameraDataSource;
  /** SHA-256 of the dataset file, used to skip downloads when nothing changed. */
  sha256?: string;
}

/** Published dataset location, as a fallback when `extra.dataBaseUrl` is missing. */
const DEFAULT_DATA_BASE_URL = 'https://sightroute.app/data';
const DATASET_FILE = 'cameras.v1.json';
const MANIFEST_FILE = 'manifest.json';
const DOWNLOAD_FILE = 'cameras.v1.json.download';
const CACHE_DIR_NAME = 'camera-data';
const MANIFEST_TIMEOUT_MS = 15_000;

/** Where the camera data is published (`extra.dataBaseUrl` in app.config.ts). */
export function dataBaseUrl(): string {
  const extra: unknown = Constants.expoConfig?.extra;
  const url =
    typeof extra === 'object' && extra !== null && 'dataBaseUrl' in extra
      ? extra.dataBaseUrl
      : undefined;
  return (typeof url === 'string' && url.length > 0 ? url : DEFAULT_DATA_BASE_URL).replace(
    /\/+$/,
    '',
  );
}

/**
 * Downloaded data lives in the cache directory. If the OS clears it, the app falls back to the
 * bundled snapshot and downloads again on the next refresh.
 */
function cacheDir(): Directory {
  return new Directory(Paths.cache, CACHE_DIR_NAME);
}

function decodeText(text: string): { generatedAt: string; cameras: Camera[] } {
  const decoded = decodeDataset(JSON.parse(text) as CompactDataset);
  if (decoded.cameras.length === 0) throw new TypeError('Camera dataset is empty');
  return decoded;
}

/** True when `a` is a strictly newer build than `b`. */
function isNewer(a: DatasetManifest, b: DatasetManifest | null): boolean {
  return !b || Date.parse(a.generatedAt) > Date.parse(b.generatedAt);
}

/** The cached download's manifest, or null when there is no complete cached download. */
async function readCachedManifest(): Promise<DatasetManifest | null> {
  const dir = cacheDir();
  const manifestFile = new File(dir, MANIFEST_FILE);
  // The manifest is written after the dataset is in place, so it marks a complete download.
  if (!manifestFile.exists || !new File(dir, DATASET_FILE).exists) return null;
  return parseManifest(JSON.parse(await manifestFile.text()));
}

async function loadCached(manifest: DatasetManifest): Promise<LoadedCameras> {
  const text = await new File(cacheDir(), DATASET_FILE).text();
  return { ...decodeText(text), source: 'cache', sha256: manifest.sha256 };
}

async function loadBundled(): Promise<LoadedCameras> {
  const asset = Asset.fromModule(bundledSnapshotModule());
  await asset.downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  const text = await new File(uri).text();
  return { ...decodeText(text), source: 'bundled', sha256: BUNDLED_MANIFEST?.sha256 };
}

/**
 * Loads the camera dataset from the device: the cached download, or the snapshot bundled with
 * the app when there is no usable cache (or the bundled one is newer, after an app update).
 * Makes no network requests; `refreshCameras` does that.
 */
export async function loadCameras(): Promise<LoadedCameras> {
  const cached = await readCachedManifest().catch(() => null);
  if (cached && !(BUNDLED_MANIFEST && isNewer(BUNDLED_MANIFEST, cached))) {
    try {
      return await loadCached(cached);
    } catch {
      // A corrupt cache must never keep cameras off the map: use the bundled snapshot.
    }
  }
  return loadBundled();
}

async function fetchManifest(baseUrl: string, signal?: AbortSignal): Promise<DatasetManifest> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  try {
    const res = await fetch(`${baseUrl}/${MANIFEST_FILE}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Camera data manifest: HTTP ${res.status}`);
    const manifest = parseManifest(await res.json());
    if (!manifest) throw new TypeError('Invalid camera data manifest');
    return manifest;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

function deleteIfExists(file: File): void {
  if (file.exists) file.delete();
}

/** The dataset in use, as far as `refreshCameras` needs to know. */
export interface CurrentDataset {
  sha256?: string;
  generatedAt?: string;
}

/**
 * Checks the published manifest and downloads the dataset when it is a different file
 * (SHA-256) built after `current`. The download is verified against the manifest and decoded
 * before it replaces the cache, so a partial or corrupt file is never used.
 *
 * Resolves to the new dataset, or null when the data on the device is already current.
 * Rejects on network or data errors; callers keep using what they have.
 */
export async function refreshCameras(
  current: CurrentDataset,
  opts: { signal?: AbortSignal; baseUrl?: string } = {},
): Promise<LoadedCameras | null> {
  const baseUrl = opts.baseUrl ?? dataBaseUrl();
  const manifest = await fetchManifest(baseUrl, opts.signal);
  if (manifest.sha256 === current.sha256) return null;
  // An older published build (the app shipped a newer snapshot) is never worth 7 MB.
  if (
    current.generatedAt !== undefined &&
    !(Date.parse(manifest.generatedAt) > Date.parse(current.generatedAt))
  ) {
    return null;
  }

  const dir = cacheDir();
  dir.create({ intermediates: true, idempotent: true });
  const temp = new File(dir, DOWNLOAD_FILE);
  deleteIfExists(temp);
  try {
    await File.downloadFileAsync(`${baseUrl}/${DATASET_FILE}`, temp, {
      idempotent: true,
      signal: opts.signal,
    });
    const digest = await temp.digest('SHA-256');
    if (digest.toLowerCase() !== manifest.sha256) {
      throw new Error('Camera data download does not match its manifest');
    }
    const decoded = decodeText(await temp.text());

    // Swap in: drop the old manifest first so a crash mid-swap leaves no half-written cache.
    const manifestFile = new File(dir, MANIFEST_FILE);
    deleteIfExists(manifestFile);
    await temp.move(new File(dir, DATASET_FILE), { overwrite: true });
    await manifestFile.write(JSON.stringify(manifest));
    return { ...decoded, source: 'download', sha256: manifest.sha256 };
  } finally {
    deleteIfExists(new File(dir, DOWNLOAD_FILE));
  }
}
