/**
 * Typical traffic for routes. Geoapify has two models: `free_flow` (its default), as if the roads
 * were empty, and `approximated`, slower on roads that usually fill up. Neither is live, and
 * `approximated` knows no time of day, so the relay asks for it only when roads are usually busy.
 */

export type TrafficModel = 'free_flow' | 'approximated';

/** Weekday rush hours, in local time: from the first hour up to, not including, the second. */
const RUSH_HOURS: readonly (readonly [number, number])[] = [
  [6, 10],
  [15, 19],
];

/**
 * The model for a route asked for at `now` by someone whose clock is in `timeZone`. Without a
 * usable time zone: `free_flow`, as before.
 */
export function trafficModelAt(now: number, timeZone: string | undefined): TrafficModel {
  if (!timeZone) return 'free_flow';
  let day: string | undefined;
  let hour = NaN;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(now);
    day = parts.find((p) => p.type === 'weekday')?.value;
    hour = Number(parts.find((p) => p.type === 'hour')?.value);
  } catch {
    return 'free_flow'; // not a time zone name
  }
  if (day === 'Sat' || day === 'Sun') return 'free_flow';
  return RUSH_HOURS.some(([from, to]) => hour >= from && hour < to) ? 'approximated' : 'free_flow';
}

/**
 * The time zone Cloudflare works out for the request (`cf.timezone`), used for this request only:
 * it is not stored or passed on.
 */
export function requestTimeZone(request: Request): string | undefined {
  const cf = (request as { cf?: { timezone?: unknown } }).cf;
  return typeof cf?.timezone === 'string' ? cf.timezone : undefined;
}
