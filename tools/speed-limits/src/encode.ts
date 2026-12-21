import {
  DEFAULT_TILE_SIZE_E5,
  DIRECTORY_ENTRY_SIZE,
  FLAG_CLASS_MASK,
  FLAG_HAS_BACKWARD,
  FLAG_ONEWAY,
  FLAG_UNIT_ASSUMED,
  FORMAT_VERSION,
  HEADER_SIZE,
  MAGIC,
} from './format';
import type { LonLat } from './geometry';
import { ByteWriter } from './varint';

export interface RoadInput {
  /** [lon, lat] degrees, already simplified, in the direction "forward" refers to. */
  coords: readonly LonLat[];
  /** ROAD_CLASSES index. */
  classCode: number;
  forward: number;
  backward: number;
  oneway: boolean;
  unitAssumed: boolean;
}

interface Piece {
  flags: number;
  forward: number;
  backward: number;
  /** Interleaved lon, lat in e5 units. */
  pts: number[];
}

/** Packs tile coordinates (each within ±32767) into one number for a Map key. */
function tileId(tx: number, ty: number): number {
  return (tx + 32768) * 65536 + (ty + 32768);
}

/**
 * Tiles crossed by the segment a-b (e5 units). Each candidate tile in the segment's bounding box
 * is kept only if the segment really passes through it (Liang–Barsky clip), so a long diagonal
 * segment isn't registered in tiles it only boxes.
 */
export function segmentTiles(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  tileSize: number,
): Array<[number, number]> {
  const tx0 = Math.floor(Math.min(ax, bx) / tileSize);
  const tx1 = Math.floor(Math.max(ax, bx) / tileSize);
  const ty0 = Math.floor(Math.min(ay, by) / tileSize);
  const ty1 = Math.floor(Math.max(ay, by) / tileSize);
  const out: Array<[number, number]> = [];
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      if ((tx0 === tx1 && ty0 === ty1) || clips(ax, ay, bx, by, tx, ty, tileSize))
        out.push([tx, ty]);
    }
  }
  return out;
}

function clips(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  tx: number,
  ty: number,
  size: number,
): boolean {
  const xmin = tx * size;
  const ymin = ty * size;
  const xmax = xmin + size;
  const ymax = ymin + size;
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  const edges: Array<[number, number]> = [
    [-dx, ax - xmin],
    [dx, xmax - ax],
    [-dy, ay - ymin],
    [dy, ymax - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}

export interface PackSummary {
  tiles: number;
  /** Road pieces written; a road crossing tiles is written once per tile. */
  pieces: number;
  /** Points written, counting the shared points at tile boundaries. */
  points: number;
  /** Roads added (before splitting by tile). */
  roads: number;
}

/** Collects roads, splits them by tile and writes a version-1 pack. */
export class PackBuilder {
  private tiles = new Map<number, Piece[]>();
  private roads = 0;

  constructor(readonly tileSize = DEFAULT_TILE_SIZE_E5) {}

  /** Returns false if the road collapsed to fewer than two distinct points. */
  add(road: RoadInput): boolean {
    const q: number[] = [];
    for (const [lon, lat] of road.coords) {
      const x = Math.round(lon * 1e5);
      const y = Math.round(lat * 1e5);
      if (q.length >= 2 && q[q.length - 2] === x && q[q.length - 1] === y) continue;
      q.push(x, y);
    }
    const n = q.length / 2;
    if (n < 2) return false;
    this.roads++;

    let flags = road.classCode & FLAG_CLASS_MASK;
    if (road.oneway) flags |= FLAG_ONEWAY;
    if (road.unitAssumed) flags |= FLAG_UNIT_ASSUMED;
    if (road.backward !== road.forward) flags |= FLAG_HAS_BACKWARD;

    // tile id -> the segment indices that cross it, in order.
    const segsByTile = new Map<number, number[]>();
    for (let i = 0; i < n - 1; i++) {
      const tiles = segmentTiles(
        q[2 * i] as number,
        q[2 * i + 1] as number,
        q[2 * i + 2] as number,
        q[2 * i + 3] as number,
        this.tileSize,
      );
      for (const [tx, ty] of tiles) {
        const id = tileId(tx, ty);
        let list = segsByTile.get(id);
        if (!list) segsByTile.set(id, (list = []));
        list.push(i);
      }
    }
    for (const [id, segs] of segsByTile) {
      let pieces = this.tiles.get(id);
      if (!pieces) this.tiles.set(id, (pieces = []));
      // Consecutive segments in the same tile become one polyline.
      let start = 0;
      for (let j = 1; j <= segs.length; j++) {
        if (j < segs.length && segs[j] === (segs[j - 1] as number) + 1) continue;
        const from = segs[start] as number;
        const to = (segs[j - 1] as number) + 1;
        pieces.push({
          flags,
          forward: road.forward,
          backward: road.backward,
          pts: q.slice(2 * from, 2 * to + 2),
        });
        start = j;
      }
    }
    return true;
  }

  build(): { bytes: Uint8Array; summary: PackSummary } {
    const ids = [...this.tiles.keys()];
    const coords = ids.map((id) => [Math.floor(id / 65536) - 32768, (id % 65536) - 32768]);
    let minTx = Infinity;
    let minTy = Infinity;
    let maxTx = -Infinity;
    let maxTy = -Infinity;
    for (const [tx, ty] of coords as Array<[number, number]>) {
      minTx = Math.min(minTx, tx);
      minTy = Math.min(minTy, ty);
      maxTx = Math.max(maxTx, tx);
      maxTy = Math.max(maxTy, ty);
    }
    if (coords.length === 0) [minTx, minTy, maxTx, maxTy] = [0, 0, -1, -1];
    const cols = maxTx - minTx + 1;
    const rows = maxTy - minTy + 1;
    if (cols > 65535 || rows > 65535) throw new RangeError('pack area too large for 16-bit grid');

    const entries = ids
      .map((id, i) => {
        const [tx, ty] = coords[i] as [number, number];
        return { id, tx, ty, key: (ty - minTy) * cols + (tx - minTx) };
      })
      .sort((a, b) => a.key - b.key);

    let pieces = 0;
    let points = 0;
    const bodies = entries.map(({ id, tx, ty }) => {
      const w = new ByteWriter();
      const list = this.tiles.get(id) as Piece[];
      w.uvarint(list.length);
      const ox = tx * this.tileSize;
      const oy = ty * this.tileSize;
      for (const p of list) {
        pieces++;
        w.u8(p.forward);
        w.u8(p.flags);
        if (p.flags & FLAG_HAS_BACKWARD) w.u8(p.backward);
        const n = p.pts.length / 2;
        points += n;
        w.uvarint(n);
        let px = ox;
        let py = oy;
        for (let i = 0; i < n; i++) {
          const x = p.pts[2 * i] as number;
          const y = p.pts[2 * i + 1] as number;
          w.svarint(x - px);
          w.svarint(y - py);
          px = x;
          py = y;
        }
      }
      return w.toBytes();
    });

    const dirSize = entries.length * DIRECTORY_ENTRY_SIZE;
    const total = HEADER_SIZE + dirSize + bodies.reduce((s, b) => s + b.length, 0);
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
    out[4] = FORMAT_VERSION;
    out[5] = 0;
    view.setUint16(6, HEADER_SIZE, true);
    view.setUint32(8, this.tileSize, true);
    view.setInt32(12, minTx, true);
    view.setInt32(16, minTy, true);
    view.setUint16(20, entries.length ? cols : 0, true);
    view.setUint16(22, entries.length ? rows : 0, true);
    view.setUint32(24, entries.length, true);
    view.setUint32(28, pieces, true);
    let offset = HEADER_SIZE + dirSize;
    entries.forEach((e, i) => {
      const body = bodies[i] as Uint8Array;
      const at = HEADER_SIZE + i * DIRECTORY_ENTRY_SIZE;
      view.setUint32(at, e.key, true);
      view.setUint32(at + 4, offset, true);
      view.setUint32(at + 8, body.length, true);
      out.set(body, offset);
      offset += body.length;
    });
    return {
      bytes: out,
      summary: { tiles: entries.length, pieces, points, roads: this.roads },
    };
  }
}
