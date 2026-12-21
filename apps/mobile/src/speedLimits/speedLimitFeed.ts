import type { Fix, SpeedUnit } from '@sightroute/core';

import { isUsableFix } from '../nav/fix';
import type { LiveSpeedLimit } from '../nav/liveSpeedLimit';
import type { PackHit } from './packLookup';

/**
 * Where a shown limit came from: a speed-limit pack on the phone, the live lookup through the
 * relay, or the planned route. Internal (tests and diagnostics); the sign looks the same.
 */
export type LimitSource = 'pack' | 'live' | 'route';

export interface SourcedLimit {
  value: number;
  unit: SpeedUnit;
  source: Exclude<LimitSource, 'route'>;
}

/** The pack is asked at most this often (it is cheap, but fixes can come faster). */
export const PACK_LOOKUP_INTERVAL_MS = 1000;
/** A new pack answer is shown once this many lookups in a row agree on it. */
export const PACK_CONFIRM_LOOKUPS = 2;
/**
 * A pack answer covers the road for this long after its last hit, so one missed lookup (a GPS
 * jump, a junction) doesn't hand over to the live lookup and back.
 */
export const PACK_HOLD_MS = 3000;
/**
 * At the start, and after the pack stops answering, the live lookup may ask only once this long
 * has passed without a pack answer: the pack usually answers within two fixes.
 */
export const LIVE_HANDOFF_MS = 3000;

export interface SpeedLimitFeedDeps {
  /** The pack answer for a fix (see `packLimitAt`), or null. */
  lookup(fix: Fix): PackHit | null;
  live: LiveSpeedLimit;
  now(): number;
}

export interface SpeedLimitFeed {
  /** Feeds a fix; `wanted` as for the live lookup (the sign is on and there is no route). */
  update(fix: Fix, wanted: boolean): void;
  /** The limit to show now, or null. */
  limit(): SourcedLimit | null;
  stop(): void;
}

/**
 * The limit for the road the driver is on, pack first: the phone's packs answer when they have
 * the road and its limit; otherwise the live lookup (`liveSpeedLimit.ts`) does. While the pack
 * answers, the live lookup is paused, not cleared: it keeps its trace and any answer it holds,
 * so it can take over at once, and it sends nothing. It can never ask more often than it does on
 * its own (at most once every 20 s), however often the pack's answer comes and goes.
 */
export function createSpeedLimitFeed(deps: SpeedLimitFeedDeps): SpeedLimitFeed {
  let shown: PackHit | null = null;
  let candidate: PackHit | null = null;
  let streak = 0;
  let lastLookupAt = Number.NEGATIVE_INFINITY;
  let lastHitAt = Number.NEGATIVE_INFINITY;
  let wantedSince: number | null = null;

  function reset(): void {
    shown = null;
    candidate = null;
    streak = 0;
    lastLookupAt = Number.NEGATIVE_INFINITY;
    lastHitAt = Number.NEGATIVE_INFINITY;
    wantedSince = null;
  }

  function look(fix: Fix, now: number): void {
    if (now - lastLookupAt < PACK_LOOKUP_INTERVAL_MS) return;
    lastLookupAt = now;
    let hit: PackHit | null;
    try {
      hit = deps.lookup(fix);
    } catch {
      // A corrupt pack must never break the trip: no pack answer, the live lookup takes over.
      hit = null;
    }
    if (!hit) {
      candidate = null;
      streak = 0;
      return;
    }
    if (candidate && candidate.value === hit.value) streak++;
    else {
      candidate = hit;
      streak = 1;
    }
    if (streak >= PACK_CONFIRM_LOOKUPS || shown?.value === hit.value) {
      shown = hit;
      lastHitAt = now;
    }
  }

  return {
    update(fix, wanted) {
      if (!wanted) {
        reset();
        deps.live.update(fix, false);
        return;
      }
      const now = deps.now();
      wantedSince ??= now;
      if (isUsableFix(fix)) look(fix, now);
      const covered = shown !== null && now - lastHitAt <= PACK_HOLD_MS;
      if (!covered) shown = null;
      const quiet = now - Math.max(lastHitAt, wantedSince) >= LIVE_HANDOFF_MS;
      deps.live.update(fix, true, !covered && quiet);
    },
    limit() {
      if (shown) return { value: shown.value, unit: shown.unit, source: 'pack' };
      const live = deps.live.limit();
      return live ? { ...live, source: 'live' } : null;
    },
    stop() {
      reset();
      deps.live.stop();
    },
  };
}
