/** Geometry helpers. No imports, so the app can reuse them with the decoder. */

/** Metres per degree of latitude (mean Earth radius 6,371,008.8 m). */
export const M_PER_DEG = (Math.PI * 6371008.8) / 180;

/** [lon, lat] in degrees. */
export type LonLat = readonly [number, number];

/** Length of a polyline in metres (equirectangular per segment; fine at road scale). */
export function lineLengthM(coords: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1] as LonLat;
    const b = coords[i] as LonLat;
    const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
    const dx = (b[0] - a[0]) * k * M_PER_DEG;
    const dy = (b[1] - a[1]) * M_PER_DEG;
    total += Math.hypot(dx, dy);
  }
  return total;
}

/**
 * Distance from (px, py) to the segment (ax, ay)-(bx, by), all in the same planar units.
 * Also returns t, the position of the closest point along the segment (0..1).
 */
export function pointSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { d: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t };
}

/**
 * Douglas–Peucker simplification with a tolerance in metres. Projects to local metres around
 * the line's first point (longitude scaled by cos(latitude)), so the tolerance means the same
 * thing at any latitude. Always keeps the first and last points. Iterative, so a very long way
 * can't overflow the stack.
 */
export function simplify(coords: readonly LonLat[], toleranceM: number): LonLat[] {
  if (coords.length <= 2) return coords.slice();
  const first = coords[0] as LonLat;
  const k = Math.cos((first[1] * Math.PI) / 180) * M_PER_DEG;
  const xs = coords.map((c) => c[0] * k);
  const ys = coords.map((c) => c[1] * M_PER_DEG);
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, coords.length - 1]];
  while (stack.length > 0) {
    const [s, e] = stack.pop() as [number, number];
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const { d } = pointSegmentDistance(
        xs[i] as number,
        ys[i] as number,
        xs[s] as number,
        ys[s] as number,
        xs[e] as number,
        ys[e] as number,
      );
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx >= 0 && maxD > toleranceM) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return coords.filter((_, i) => keep[i] === 1);
}
