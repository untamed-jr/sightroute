import type { LatLng } from '@sightroute/core';

import type { Bbox } from './manifest';

/** Metres per degree of latitude. */
const M_PER_DEG = 111_195;

/** Whether `p` is within `marginM` of the bbox (0: inside it). */
export function nearBbox(bbox: Bbox, p: LatLng, marginM = 0): boolean {
  const [w, s, e, n] = bbox;
  const dLat = marginM / M_PER_DEG;
  const dLon = marginM / (M_PER_DEG * Math.max(0.05, Math.cos((p.lat * Math.PI) / 180)));
  return p.lat >= s - dLat && p.lat <= n + dLat && p.lon >= w - dLon && p.lon <= e + dLon;
}

/**
 * The states whose bbox holds `p`, or comes within `marginM` of it: the state you're in and,
 * near a border, the one across it. Bboxes overlap, so this is a set, never one answer; it is
 * worked out from the manifest alone, with no network lookup.
 */
export function statesNear<T extends { id: string; bbox: Bbox }>(
  states: readonly T[],
  p: LatLng,
  marginM = 0,
): T[] {
  return states.filter((s) => nearBbox(s.bbox, p, marginM));
}

/** Points along `shape` no more than about `stepM` apart, ends included. */
function sample(shape: readonly LatLng[], stepM: number): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i]!;
    out.push(a);
    const b = shape[i + 1];
    if (!b) break;
    const k = Math.cos((a.lat * Math.PI) / 180);
    const d = Math.hypot((b.lat - a.lat) * M_PER_DEG, (b.lon - a.lon) * M_PER_DEG * k);
    const n = Math.floor(d / stepM);
    for (let j = 1; j <= n; j++) {
      const t = j / (n + 1);
      out.push({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
    }
  }
  return out;
}

/** The states a route passes through (or within `marginM` of), in the order it reaches them. */
export function statesAlong<T extends { id: string; bbox: Bbox }>(
  states: readonly T[],
  shape: readonly LatLng[],
  marginM = 0,
  stepM = 2000,
): T[] {
  const found: T[] = [];
  for (const p of sample(shape, stepM)) {
    for (const s of states) {
      if (!found.includes(s) && nearBbox(s.bbox, p, marginM)) found.push(s);
    }
    if (found.length === states.length) break;
  }
  return found;
}
