/** At most this many reports per rolling hour, on this device, so nobody can spam OSM from the app. */
export const MAX_REPORTS_PER_HOUR = 5;
export const WINDOW_MS = 60 * 60 * 1000;

/** Send times still inside the rolling hour. */
export function recentSends(sentAt: readonly number[], now: number): number[] {
  return sentAt.filter((t) => t <= now && now - t < WINDOW_MS);
}

export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  /** When the next report is allowed, if now is not. */
  retryAt?: number;
}

export function rateLimitStatus(sentAt: readonly number[], now: number): RateLimitStatus {
  const recent = recentSends(sentAt, now).sort((a, b) => a - b);
  const remaining = Math.max(0, MAX_REPORTS_PER_HOUR - recent.length);
  if (remaining > 0) return { allowed: true, remaining };
  const oldest = recent[recent.length - MAX_REPORTS_PER_HOUR] ?? now;
  return { allowed: false, remaining: 0, retryAt: oldest + WINDOW_MS };
}
