import type { Fix } from '@sightroute/core';
import { nearestLimit, type Pack } from '@sightroute/speed-limits';

/**
 * The posted limit from the speed-limit packs on the phone (`tools/speed-limits`): instant,
 * offline and free. Packs hold only roads with a tagged limit, so the nearest packed road may not
 * be the one being driven (an untagged street beside a tagged one, or a tagged cross street at a
 * junction). The lookup is strict to keep that from showing a wrong limit:
 * - only roads within {@link PACK_MAX_DISTANCE_M} of the fix;
 * - when moving, only roads lined up with the heading, within {@link PACK_MAX_HEADING_OFF_DEG};
 * - when the heading is unknown (stopped or crawling), only within {@link PACK_STILL_DISTANCE_M}.
 * Anything else is "no answer", and the caller asks the live lookup instead.
 */

export const PACK_MAX_DISTANCE_M = 20;
export const PACK_STILL_DISTANCE_M = 8;
export const PACK_MAX_HEADING_OFF_DEG = 30;
/** Below this, GPS heading is unreliable and is not used. */
export const PACK_HEADING_MIN_SPEED_MPS = 2;

export interface PackHit {
  /** mph, as the pack stores it. */
  value: number;
  unit: 'mph';
  /**
   * The OSM value was a bare number taken as mph (or as km/h when above 85), as the pack builder
   * decided. The number is already in mph, so it is shown like any other; the flag is kept for
   * tests and later tuning.
   */
  unitAssumed: boolean;
  roadClass: string;
  distanceM: number;
}

/** The packs that may cover a point. */
export type PacksAt = (lat: number, lon: number) => readonly Pack[];

/** The pack limit for one fix, or null: no packed road matches, or it has no limit that way. */
export function packLimitAt(packs: readonly Pack[], fix: Fix): PackHit | null {
  const moving =
    fix.heading !== undefined && fix.speed !== undefined && fix.speed >= PACK_HEADING_MIN_SPEED_MPS;
  let best: ReturnType<typeof nearestLimit> = null;
  for (const pack of packs) {
    const r = moving
      ? nearestLimit(pack, fix.lat, fix.lon, fix.heading, {
          maxDistanceM: PACK_MAX_DISTANCE_M,
          maxHeadingOffDeg: PACK_MAX_HEADING_OFF_DEG,
        })
      : nearestLimit(pack, fix.lat, fix.lon, undefined, { maxDistanceM: PACK_STILL_DISTANCE_M });
    if (r && (!best || r.distanceM < best.distanceM)) best = r;
  }
  if (!best || best.mph === null) return null;
  return {
    value: best.mph,
    unit: 'mph',
    unitAssumed: best.road.unitAssumed,
    roadClass: best.road.roadClass,
    distanceM: best.distanceM,
  };
}

/** The tile offsets around a point's tile, in the order {@link warmNeighbour} visits them. */
const AROUND = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
] as const;

/**
 * Decodes one of the 9 tiles around a point (the `step`-th, cycling), so the tile a driver enters
 * next is usually decoded already, between fixes rather than inside the lookup for one. Decoded
 * tiles are kept by the pack's own LRU cache, and a tile that is already decoded costs nothing.
 */
export function warmNeighbour(
  packs: readonly Pack[],
  lat: number,
  lon: number,
  step: number,
): void {
  const [dc, dr] = AROUND[((step % AROUND.length) + AROUND.length) % AROUND.length]!;
  for (const pack of packs) {
    const { tileSize, minTx, minTy } = pack.header;
    const col = Math.floor((lon * 1e5) / tileSize) - minTx;
    const row = Math.floor((lat * 1e5) / tileSize) - minTy;
    pack.tile(col + dc, row + dr);
  }
}
