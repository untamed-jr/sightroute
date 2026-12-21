/**
 * Decoder and nearest-road lookup for speed-limit packs. Takes the decompressed pack bytes
 * (decompression is the caller's job) and imports only format.ts, varint.ts and geometry.ts,
 * which have no imports themselves, so the app can reuse these files unchanged.
 */
import {
  DIRECTORY_ENTRY_SIZE,
  FLAG_CLASS_MASK,
  FLAG_HAS_BACKWARD,
  FLAG_ONEWAY,
  FLAG_UNIT_ASSUMED,
  FORMAT_VERSION,
  LIMIT_MAX_MPH,
  LIMIT_UNKNOWN,
  MAGIC,
  ROAD_CLASSES,
  type RoadClass,
} from './format';
import { M_PER_DEG, pointSegmentDistance } from './geometry';
import { ByteReader } from './varint';

export interface PackHeader {
  version: number;
  headerSize: number;
  tileSize: number;
  minTx: number;
  minTy: number;
  cols: number;
  rows: number;
  tileCount: number;
  pieceCount: number;
}

export interface DecodedRoad {
  roadClass: RoadClass;
  oneway: boolean;
  unitAssumed: boolean;
  /** Limit byte in the drawn direction. */
  forward: number;
  /** Limit byte against the drawn direction (equal to forward unless tagged per direction). */
  backward: number;
  /** Interleaved lon, lat in e5 units. */
  coords: Int32Array;
  /** Bounding box of coords in e5 units, so a lookup can skip roads that are out of reach. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Pack {
  header: PackHeader;
  bytes: Uint8Array;
  /** Roads in the tile at grid column/row; empty if the tile has none. Cached. */
  tile(col: number, row: number): DecodedRoad[];
}

export function readHeader(bytes: Uint8Array): PackHeader {
  if (bytes.length < 32) throw new Error('not a speed-limit pack: too short');
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== MAGIC.charCodeAt(i)) throw new Error('not a speed-limit pack: bad magic');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = bytes[4] as number;
  if (version !== FORMAT_VERSION)
    throw new Error(`unsupported speed-limit pack version ${version}`);
  return {
    version,
    headerSize: view.getUint16(6, true),
    tileSize: view.getUint32(8, true),
    minTx: view.getInt32(12, true),
    minTy: view.getInt32(16, true),
    cols: view.getUint16(20, true),
    rows: view.getUint16(22, true),
    tileCount: view.getUint32(24, true),
    pieceCount: view.getUint32(28, true),
  };
}

function decodeTile(bytes: Uint8Array, offset: number, length: number, ox: number, oy: number) {
  const r = new ByteReader(bytes.subarray(offset, offset + length));
  const count = r.uvarint();
  const roads: DecodedRoad[] = [];
  for (let i = 0; i < count; i++) {
    const forward = r.u8();
    const flags = r.u8();
    const backward = flags & FLAG_HAS_BACKWARD ? r.u8() : forward;
    const n = r.uvarint();
    const coords = new Int32Array(n * 2);
    let x = ox;
    let y = oy;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let j = 0; j < n; j++) {
      x += r.svarint();
      y += r.svarint();
      coords[2 * j] = x;
      coords[2 * j + 1] = y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    roads.push({
      roadClass: ROAD_CLASSES[flags & FLAG_CLASS_MASK] ?? 'unclassified',
      oneway: (flags & FLAG_ONEWAY) !== 0,
      unitAssumed: (flags & FLAG_UNIT_ASSUMED) !== 0,
      forward,
      backward,
      coords,
      minX,
      minY,
      maxX,
      maxY,
    });
  }
  return roads;
}

/** Opens a decompressed pack. Only the header is read now; tiles are decoded on demand. */
export function openPack(bytes: Uint8Array, cacheSize = 64): Pack {
  const header = readHeader(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cache = new Map<number, DecodedRoad[]>();

  const find = (key: number): number => {
    let lo = 0;
    let hi = header.tileCount - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const k = view.getUint32(header.headerSize + mid * DIRECTORY_ENTRY_SIZE, true);
      if (k === key) return mid;
      if (k < key) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  };

  return {
    header,
    bytes,
    tile(col, row) {
      if (col < 0 || row < 0 || col >= header.cols || row >= header.rows) return [];
      const key = row * header.cols + col;
      const hit = cache.get(key);
      if (hit) {
        // Refresh its place in the LRU order.
        cache.delete(key);
        cache.set(key, hit);
        return hit;
      }
      const idx = find(key);
      let roads: DecodedRoad[] = [];
      if (idx >= 0) {
        const at = header.headerSize + idx * DIRECTORY_ENTRY_SIZE;
        roads = decodeTile(
          bytes,
          view.getUint32(at + 4, true),
          view.getUint32(at + 8, true),
          (header.minTx + col) * header.tileSize,
          (header.minTy + row) * header.tileSize,
        );
      }
      cache.set(key, roads);
      if (cache.size > cacheSize) cache.delete(cache.keys().next().value as number);
      return roads;
    },
  };
}

/** Every road piece in the pack, tile by tile (for tests and tools; the app uses tile()). */
export function decodeAll(pack: Pack): DecodedRoad[] {
  const out: DecodedRoad[] = [];
  const { header } = pack;
  const view = new DataView(pack.bytes.buffer, pack.bytes.byteOffset, pack.bytes.byteLength);
  for (let i = 0; i < header.tileCount; i++) {
    const key = view.getUint32(header.headerSize + i * DIRECTORY_ENTRY_SIZE, true);
    out.push(...pack.tile(key % header.cols, Math.floor(key / header.cols)));
  }
  return out;
}

export interface NearestLimitOptions {
  /** Ignore roads farther than this. Default 30 m. */
  maxDistanceM?: number;
  /**
   * Extra metres of "distance" per degree the travel heading is off the road's axis. Keeps a
   * cross street from winning at an intersection. Default 0.2 (45 degrees off = 9 m).
   */
  headingPenaltyMPerDeg?: number;
  /**
   * With a heading: skip road segments whose axis is more than this many degrees off it (either
   * way along the road), so a cross street is never taken for the road being driven. Default:
   * no limit.
   */
  maxHeadingOffDeg?: number;
}

export interface NearestLimitResult {
  /** Posted limit in mph for the direction of travel, or null if not known. */
  mph: number | null;
  /** Raw limit byte for that direction (see LIMIT_* in format.ts). */
  limit: number;
  /** "forward"/"backward" relative to the OSM way when a heading was given, else "unknown". */
  direction: 'forward' | 'backward' | 'unknown';
  distanceM: number;
  road: DecodedRoad;
}

function angleDiff(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

function mphOf(limit: number): number | null {
  return limit !== LIMIT_UNKNOWN && limit <= LIMIT_MAX_MPH ? limit : null;
}

/**
 * The speed limit of the road nearest to (lat, lon). With a heading (degrees clockwise from
 * north, the direction of travel), it prefers roads lined up with it, skips oneway roads driven
 * the wrong way (usually the other carriageway), and picks the limit for that direction.
 * Decodes only the tiles within maxDistanceM of the point.
 */
export function nearestLimit(
  pack: Pack,
  lat: number,
  lon: number,
  heading?: number,
  options: NearestLimitOptions = {},
): NearestLimitResult | null {
  const maxD = options.maxDistanceM ?? 30;
  const penalty = options.headingPenaltyMPerDeg ?? 0.2;
  const maxOff = options.maxHeadingOffDeg ?? 180;
  const { header } = pack;
  const kx = Math.cos((lat * Math.PI) / 180) * M_PER_DEG * 1e-5; // metres per e5 of longitude
  const ky = M_PER_DEG * 1e-5;
  const px = lon * 1e5;
  const py = lat * 1e5;
  const rx = maxD / kx;
  const ry = maxD / ky;
  const c0 = Math.floor((px - rx) / header.tileSize) - header.minTx;
  const c1 = Math.floor((px + rx) / header.tileSize) - header.minTx;
  const r0 = Math.floor((py - ry) / header.tileSize) - header.minTy;
  const r1 = Math.floor((py + ry) / header.tileSize) - header.minTy;

  let best: NearestLimitResult | null = null;
  let bestScore = Infinity;
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      for (const road of pack.tile(col, row)) {
        // Out of reach of the query box: skip without looking at its segments.
        if (
          road.maxX < px - rx ||
          road.minX > px + rx ||
          road.maxY < py - ry ||
          road.minY > py + ry
        )
          continue;
        const c = road.coords;
        for (let i = 0; i + 3 < c.length; i += 2) {
          const ax = ((c[i] as number) - px) * kx;
          const ay = ((c[i + 1] as number) - py) * ky;
          const bx = ((c[i + 2] as number) - px) * kx;
          const by = ((c[i + 3] as number) - py) * ky;
          const { d } = pointSegmentDistance(0, 0, ax, ay, bx, by);
          if (d > maxD) continue;
          let score = d;
          let direction: NearestLimitResult['direction'] = 'unknown';
          if (heading !== undefined && (ax !== bx || ay !== by)) {
            const bearing = ((Math.atan2(bx - ax, by - ay) * 180) / Math.PI + 360) % 360;
            const diff = angleDiff(heading, bearing);
            direction = diff <= 90 ? 'forward' : 'backward';
            if (road.oneway && diff > 120) continue;
            const off = Math.min(diff, 180 - diff);
            if (off > maxOff) continue;
            score += off * penalty;
          }
          if (score >= bestScore) continue;
          bestScore = score;
          let limit: number;
          if (direction === 'backward') limit = road.backward;
          else if (direction === 'forward') limit = road.forward;
          else {
            // No heading: the limit if both directions agree, else the lower known one.
            const known = [road.forward, road.backward].filter((l) => mphOf(l) !== null);
            limit = known.length ? Math.min(...known) : road.forward;
          }
          best = { mph: mphOf(limit), limit, direction, distanceM: d, road };
        }
      }
    }
  }
  return best;
}
