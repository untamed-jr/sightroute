/**
 * The pack manifest (`manifest.json`) the publish workflow uploads next to the packs, and the
 * app reads to know which states exist, how big they are, whether its copy is current and which
 * states a point may be in (by bbox, with no network lookup).
 */
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { DIRECTORY_ENTRY_SIZE, FORMAT_VERSION } from './format';
import { readHeader } from './decode';
import { stateBySlug } from './states';

/** Version of the manifest's own shape. The app ignores a manifest of another version. */
export const PACK_MANIFEST_VERSION = 1;

export interface ManifestState {
  /** Geofabrik slug, also the pack's file name: `{id}.srsl`. */
  id: string;
  /** USPS code. */
  code: string;
  name: string;
  /** Build date (YYYY-MM-DD) of this pack. */
  version: string;
  /** Pack format version (the header's version byte). */
  format: number;
  /** Size of the raw pack, as stored on the phone. */
  bytes: number;
  /** Size of the gzip transfer. */
  gzipBytes: number;
  /** Lowercase hex SHA-256 of the raw pack (what the phone has after the HTTP stack inflates it). */
  sha256: string;
  /** [west, south, east, north] in degrees: the outer edge of the tiles that hold roads. */
  bbox: [number, number, number, number];
}

export interface PackManifest {
  manifestVersion: number;
  generatedAt: string;
  license: 'ODbL-1.0';
  attribution: '© OpenStreetMap contributors';
  states: ManifestState[];
}

const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** The bbox of the tiles in a pack's directory, in degrees. */
export function packBbox(bytes: Uint8Array): [number, number, number, number] {
  const h = readHeader(bytes);
  if (h.tileCount === 0) throw new Error('empty pack');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let c0 = Infinity;
  let c1 = -Infinity;
  let r0 = Infinity;
  let r1 = -Infinity;
  for (let i = 0; i < h.tileCount; i++) {
    const key = view.getUint32(h.headerSize + i * DIRECTORY_ENTRY_SIZE, true);
    const col = key % h.cols;
    const row = Math.floor(key / h.cols);
    c0 = Math.min(c0, col);
    c1 = Math.max(c1, col);
    r0 = Math.min(r0, row);
    r1 = Math.max(r1, row);
  }
  const deg = (t: number) => round5((t * h.tileSize) / 1e5);
  return [deg(h.minTx + c0), deg(h.minTy + r0), deg(h.minTx + c1 + 1), deg(h.minTy + r1 + 1)];
}

export interface BuiltPack {
  slug: string;
  raw: Uint8Array;
  gzip: Uint8Array;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function buildManifest(
  packs: readonly BuiltPack[],
  opts: { version: string; generatedAt?: string },
): PackManifest {
  const states = packs.map(({ slug, raw, gzip }): ManifestState => {
    const state = stateBySlug(slug);
    if (!state) throw new Error(`${slug} is not a US state or DC`);
    let inflated: Uint8Array;
    try {
      inflated = gunzipSync(gzip);
    } catch {
      throw new Error(`${slug}: the .gz file is not gzip`);
    }
    if (!sameBytes(inflated, raw)) throw new Error(`${slug}: the .gz file is not the raw pack`);
    const header = readHeader(raw);
    if (header.version !== FORMAT_VERSION)
      throw new Error(`${slug}: pack format ${header.version}`);
    return {
      id: slug,
      code: state.code,
      name: state.name,
      version: opts.version,
      format: header.version,
      bytes: raw.length,
      gzipBytes: gzip.length,
      sha256: createHash('sha256').update(raw).digest('hex'),
      bbox: packBbox(raw),
    };
  });
  states.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    manifestVersion: PACK_MANIFEST_VERSION,
    generatedAt: opts.generatedAt ?? new Date().toISOString(),
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    states,
  };
}
