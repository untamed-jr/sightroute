/**
 * The speed-limit pack manifest the relay serves at `/v1/packs/manifest.json`, written by
 * `tools/speed-limits` (`src/manifest.ts`). Only the fields the app relies on are checked; a state
 * with a malformed entry or a pack format this app can't read is left out.
 */

/** The pack format this app reads (the decoder's FORMAT_VERSION). */
export const SUPPORTED_PACK_FORMAT = 1;
export const MANIFEST_VERSION = 1;

export type Bbox = [west: number, south: number, east: number, north: number];

export interface PackEntry {
  /** Geofabrik slug, e.g. `new-york`; the pack is `/v1/packs/{id}.srsl`. */
  id: string;
  /** USPS code, e.g. `NY`. */
  code: string;
  name: string;
  /** Build date of the pack, YYYY-MM-DD. */
  version: string;
  format: number;
  /** Raw size, as stored on the phone. */
  bytes: number;
  /** Size on the wire (gzip). */
  gzipBytes: number;
  /** Lowercase hex SHA-256 of the raw pack. */
  sha256: string;
  bbox: Bbox;
}

export interface PackManifest {
  generatedAt: string;
  states: PackEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function parseEntry(value: unknown): PackEntry | null {
  if (!isRecord(value)) return null;
  const { id, code, name, version, format, bytes, gzipBytes, sha256, bbox } = value;
  if (typeof id !== 'string' || !/^[a-z]+(-[a-z]+)*$/.test(id)) return null;
  if (typeof code !== 'string' || !/^[A-Z]{2}$/.test(code)) return null;
  if (typeof name !== 'string' || name.length === 0) return null;
  if (typeof version !== 'string' || version.length === 0) return null;
  if (format !== SUPPORTED_PACK_FORMAT) return null;
  if (!isCount(bytes) || !isCount(gzipBytes)) return null;
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (!Array.isArray(bbox) || bbox.length !== 4) return null;
  if (!bbox.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const [w, s, e, n] = bbox as number[];
  if (!(w! < e! && s! < n!)) return null;
  return { id, code, name, version, format, bytes, gzipBytes, sha256, bbox: [w!, s!, e!, n!] };
}

/** The manifest's usable states, or null when it is malformed or of another version. */
export function parsePackManifest(value: unknown): PackManifest | null {
  if (!isRecord(value) || value.manifestVersion !== MANIFEST_VERSION) return null;
  if (typeof value.generatedAt !== 'string' || !Array.isArray(value.states)) return null;
  const states = value.states.map(parseEntry).filter((s): s is PackEntry => s !== null);
  return { generatedAt: value.generatedAt, states };
}
