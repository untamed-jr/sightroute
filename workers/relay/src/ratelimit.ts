/**
 * Per-client rate limiting with the Workers Rate Limiting binding. Counters live in memory at the
 * Cloudflare location and are never persisted. The key is a SHA-256 of the client's network, so
 * the raw address is not handed to the limiter. This is pseudonymisation, not anonymity: an IPv4
 * hash can be reversed by enumeration. What protects users is that the key is held in memory only,
 * for the 60-second window, and never stored or logged.
 *
 * The network is the full IPv4 address, or for IPv6 the /64 the address is in: one home, phone or
 * server is normally given a whole /64, so keying on the full IPv6 address would let one client
 * use 2^64 keys.
 */

export type RateLimitResult = 'ok' | 'limited' | 'unavailable';

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The first four 16-bit groups (the /64) of an IPv6 address, expanded and lower-cased, e.g.
 * `2001:db8:0:1`. null when `ip` is not an IPv6 address this can read.
 */
export function ipv6Prefix64(ip: string): string | null {
  let addr = ip.trim().toLowerCase();
  // A zone index (`fe80::1%eth0`) is not part of the address.
  const zone = addr.indexOf('%');
  if (zone !== -1) addr = addr.slice(0, zone);
  if (!addr.includes(':') || !/^[0-9a-f:.]+$/.test(addr)) return null;
  // An embedded IPv4 tail (`::ffff:192.0.2.1`) fills the last two groups, never the /64.
  const parts = addr.split('::');
  if (parts.length > 2) return null;
  const groups = (s: string): string[] => (s === '' ? [] : s.split(':'));
  const head = groups(parts[0]!);
  const tail = parts.length === 2 ? groups(parts[1]!) : [];
  const tailCount = tail.reduce((n, g) => n + (g.includes('.') ? 2 : 1), 0);
  const missing = 8 - head.length - tailCount;
  if (parts.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(parts.length === 2 ? missing : 0).fill('0'), ...tail];
  const first = all.slice(0, 4);
  if (first.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return first.map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

/** What a client is counted by: the IPv4 address, or the IPv6 /64 (`<prefix>::/64`). */
export function clientNetwork(ip: string): string {
  const prefix = ipv6Prefix64(ip);
  return prefix === null ? ip : `${prefix}::/64`;
}

/**
 * A 128-bit hex key derived from the connecting network ({@link clientNetwork}). `scope` keeps the
 * counters of different limits apart (for example `route`), so one kind of request cannot use up
 * another's allowance.
 */
export async function clientKey(request: Request, scope = ''): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const prefix = scope ? `${scope}:` : '';
  return (await sha256Hex(`sightroute-relay:${prefix}${clientNetwork(ip)}`)).slice(0, 32);
}

export async function checkRateLimit(
  limiter: RateLimit | undefined,
  request: Request,
  scope = '',
): Promise<RateLimitResult> {
  try {
    if (!limiter) return 'unavailable';
    const { success } = await limiter.limit({ key: await clientKey(request, scope) });
    return success ? 'ok' : 'limited';
  } catch {
    return 'unavailable';
  }
}
