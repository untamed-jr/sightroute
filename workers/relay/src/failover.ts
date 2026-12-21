/**
 * The overflow switch-over. Geoapify (free plan, 3,000 credits a day) stays the main provider.
 * When it runs out of credits, refuses the key, answers 5xx or times out, the relay answers the
 * same request from a backup instead: LocationIQ for search (`locationiq.ts`) and openrouteservice
 * for routes (`ors.ts`). A backup is used only when its key is set; without keys the relay
 * behaves exactly as before.
 *
 * After a failure the relay stops asking Geoapify for a while, so a spent quota is not hammered:
 * until the next midnight UTC after a quota answer, and for {@link COOL_OFF_MS} after an error (a
 * 5xx, a timeout). A plain 429 (a burst over Geoapify's 5 a second) fails over that request only. The memory is a module variable, so it lives per Worker isolate (each Cloudflare
 * location runs its own, and a new isolate asks Geoapify again). No binding, nothing stored, and
 * nothing about any user: only a time.
 *
 * The backups' own rate limits are kept the same way, per isolate (`WindowLimiter`): a best effort
 * that keeps one busy isolate from tripping them. Across isolates their 429 answers still come
 * back as the app's normal "busy" error.
 */

import { UPSTREAM_TIMEOUT_MS, type UpstreamFailure, type UpstreamResult } from './upstream';

export interface BackupConfig {
  /** LocationIQ access token for search failover. Secret; search has no backup without it. */
  LOCATIONIQ_API_KEY?: string;
  /** openrouteservice (HeiGIT) key for routing failover. Secret; no routing backup without it. */
  ORS_API_KEY?: string;
}

/** How long Geoapify is left alone after an error (a 5xx, a timeout, a network failure). */
export const COOL_OFF_MS = 60_000;

/** LocationIQ free plan: 2 requests a second and 60 a minute (pricing page, Dec 2026). */
export const LOCATIONIQ_PER_SECOND = 2;
export const LOCATIONIQ_PER_MINUTE = 60;

/** openrouteservice Standard plan: 40 directions requests a minute. */
export const ORS_PER_MINUTE = 40;

/**
 * The app gives up on the relay after 15 s (`RELAY_TIMEOUT_MS`). A backup asked after Geoapify
 * failed gets what is left of this budget, at least {@link MIN_BACKUP_TIMEOUT_MS}.
 */
export const REQUEST_BUDGET_MS = 13_000;
export const MIN_BACKUP_TIMEOUT_MS = 2_000;

/** The first instant of the next UTC day. */
export function nextMidnightUtc(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/** Geoapify is not asked before this time (ms since the epoch). 0: ask it. */
let geoapifyRestUntil = 0;

/** Whether Geoapify is being left alone right now. */
export function geoapifyResting(now = Date.now()): boolean {
  return now < geoapifyRestUntil;
}

/**
 * Remembers a Geoapify failure: a quota answer rests it until midnight UTC, an error for
 * {@link COOL_OFF_MS}. A burst limit (`rate`) or a translation failure (no `failure`) is not
 * remembered. Never shortens a rest already running.
 */
export function noteGeoapifyFailure(failure: UpstreamFailure | undefined, now = Date.now()): void {
  if (failure === undefined || failure === 'rate') return;
  const until = failure === 'quota' ? nextMidnightUtc(now) : now + COOL_OFF_MS;
  geoapifyRestUntil = Math.max(geoapifyRestUntil, until);
}

/**
 * A sliding-window request counter for one isolate: at most `limit` requests in any `windowMs`.
 */
export class WindowLimiter {
  private stamps: number[] = [];

  constructor(
    readonly limit: number,
    readonly windowMs: number,
  ) {}

  /** Whether a request may go now (without counting it). */
  allows(now = Date.now()): boolean {
    this.stamps = this.stamps.filter((t) => now - t < this.windowMs);
    return this.stamps.length < this.limit;
  }

  record(now = Date.now()): void {
    this.stamps.push(now);
  }

  reset(): void {
    this.stamps = [];
  }
}

const locationiqLimits = [
  new WindowLimiter(LOCATIONIQ_PER_SECOND, 1_000),
  new WindowLimiter(LOCATIONIQ_PER_MINUTE, 60_000),
];
const orsLimits = [new WindowLimiter(ORS_PER_MINUTE, 60_000)];

/** Counts one request against every limit, or refuses (counting nothing) if any is full. */
function take(limits: WindowLimiter[], now = Date.now()): boolean {
  if (!limits.every((l) => l.allows(now))) return false;
  for (const l of limits) l.record(now);
  return true;
}

export function takeLocationiq(now = Date.now()): boolean {
  return take(locationiqLimits, now);
}

export function takeOrs(now = Date.now()): boolean {
  return take(orsLimits, now);
}

/** Forgets every failure and count (tests, and a fresh isolate). */
export function resetFailoverState(): void {
  geoapifyRestUntil = 0;
  for (const l of [...locationiqLimits, ...orsLimits]) l.reset();
}

/** A backup call, given how long it may take. */
export type Backup = (timeoutMs: number) => Promise<UpstreamResult>;

/** For endpoints with no backup: the app's normal "busy" answer, without calling anything. */
export const NO_BACKUP: Backup = async () => ({ kind: 'unavailable' });

/**
 * Runs `primary` (Geoapify) and, if it is unavailable, `backup`. While Geoapify rests, goes
 * straight to the backup. `backup` null (its key is not set) means exactly the old behaviour:
 * Geoapify every time, its failure passed on, nothing remembered. A rejection (bad input or no
 * route) is an answer, never a reason to fail over.
 *
 * `remember`: which of this call's failures rest Geoapify. `'quota'` for category search, which has
 * no backup, so one of its 5xx or timeouts does not push routing and search onto the backups for a
 * minute. `'none'` for speed limits: map matching can refuse or limit on its own while routing and
 * search still work. Either way, a rest already running is honoured.
 */
export async function withFailover(
  primary: () => Promise<UpstreamResult>,
  backup: Backup | null,
  { remember = 'all' }: { remember?: 'all' | 'quota' | 'none' } = {},
): Promise<UpstreamResult> {
  if (!backup) return primary();
  if (geoapifyResting()) return backup(UPSTREAM_TIMEOUT_MS);
  const started = Date.now();
  const result = await primary();
  if (result.kind !== 'unavailable') return result;
  if (remember === 'all' || (remember === 'quota' && result.failure === 'quota')) {
    noteGeoapifyFailure(result.failure);
  }
  const left = REQUEST_BUDGET_MS - (Date.now() - started);
  return backup(Math.min(UPSTREAM_TIMEOUT_MS, Math.max(MIN_BACKUP_TIMEOUT_MS, left)));
}
