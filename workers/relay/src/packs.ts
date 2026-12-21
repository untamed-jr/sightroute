/**
 * Speed-limit packs (`tools/speed-limits`) from the R2 bucket bound as `PACKS`:
 *
 * - `GET /v1/packs/manifest.json`: which states there are, their sizes and SHA-256.
 * - `GET /v1/packs/{state}.srsl`: one state's pack. When the phone accepts gzip (iOS and Android
 *   HTTP stacks always do), the pre-compressed `.srsl.gz` object is sent as is with
 *   `Content-Encoding: gzip` (`encodeBody: "manual"`), and the phone's HTTP stack inflates it on
 *   the way in. `?encoding=identity`, or no gzip in `Accept-Encoding`, gets the raw object.
 *
 * Packs are public OpenStreetMap data. The request says only which state, and nothing about the
 * caller is passed to R2 or kept. R2 reads through a Worker binding have no egress fee.
 *
 * Objects live under `v1/` (the pack format version): `v1/manifest.json`, `v1/{state}.srsl` and
 * `v1/{state}.srsl.gz`. Without the binding (the bucket isn't set up yet) every pack route is a
 * 404, and the app keeps using the live lookup.
 */

export const PACKS_PREFIX = '/v1/packs/';
const OBJECT_PREFIX = 'v1/';

/** Geofabrik slugs of the 50 states and DC; the same list as tools/speed-limits/src/states.ts. */
export const PACK_STATES: ReadonlySet<string> = new Set([
  'alabama',
  'alaska',
  'arizona',
  'arkansas',
  'california',
  'colorado',
  'connecticut',
  'delaware',
  'district-of-columbia',
  'florida',
  'georgia',
  'hawaii',
  'idaho',
  'illinois',
  'indiana',
  'iowa',
  'kansas',
  'kentucky',
  'louisiana',
  'maine',
  'maryland',
  'massachusetts',
  'michigan',
  'minnesota',
  'mississippi',
  'missouri',
  'montana',
  'nebraska',
  'nevada',
  'new-hampshire',
  'new-jersey',
  'new-mexico',
  'new-york',
  'north-carolina',
  'north-dakota',
  'ohio',
  'oklahoma',
  'oregon',
  'pennsylvania',
  'rhode-island',
  'south-carolina',
  'south-dakota',
  'tennessee',
  'texas',
  'utah',
  'vermont',
  'virginia',
  'washington',
  'west-virginia',
  'wisconsin',
  'wyoming',
]);

/** The manifest changes monthly; the app checks it at most daily. */
const MANIFEST_CACHE = 'private, max-age=3600';
const PACK_CACHE = 'private, max-age=86400';

export type PackTarget = { kind: 'manifest' } | { kind: 'pack'; state: string };

/** What a `/v1/packs/...` path asks for, or null for anything else (a 404). */
export function packTarget(pathname: string): PackTarget | null {
  if (!pathname.startsWith(PACKS_PREFIX)) return null;
  const name = pathname.slice(PACKS_PREFIX.length);
  if (name === 'manifest.json') return { kind: 'manifest' };
  const m = /^([a-z-]+)\.srsl$/.exec(name);
  if (!m || !PACK_STATES.has(m[1] as string)) return null;
  return { kind: 'pack', state: m[1] as string };
}

function acceptsGzip(request: Request): boolean {
  if (new URL(request.url).searchParams.get('encoding') === 'identity') return false;
  // Cloudflare may rewrite Accept-Encoding before the Worker runs; `cf` keeps the phone's own.
  const cf = (request as { cf?: { clientAcceptEncoding?: unknown } }).cf;
  const header =
    typeof cf?.clientAcceptEncoding === 'string'
      ? cf.clientAcceptEncoding
      : (request.headers.get('accept-encoding') ?? '');
  return header.split(',').some((part) => {
    const [name, ...params] = part.split(';').map((p) => p.trim().toLowerCase());
    if (name !== 'gzip') return false;
    const q = params.find((p) => p.startsWith('q='));
    return q === undefined || Number(q.slice(2)) > 0;
  });
}

function baseHeaders(): Headers {
  return new Headers({
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
}

export type PackResponse = Response | 'not_found';

/**
 * The object for `target`, or 'not_found' (no binding, or not uploaded). Throws when R2 fails;
 * the caller answers 503.
 */
export async function servePack(
  bucket: R2Bucket | undefined,
  target: PackTarget,
  request: Request,
): Promise<PackResponse> {
  if (!bucket) return 'not_found';
  const headers = baseHeaders();
  if (target.kind === 'manifest') {
    const object = await bucket.get(`${OBJECT_PREFIX}manifest.json`);
    if (!object) return 'not_found';
    headers.set('content-type', 'application/json; charset=utf-8');
    headers.set('cache-control', MANIFEST_CACHE);
    headers.set('etag', object.httpEtag);
    return new Response(object.body, { headers });
  }
  const gzip = acceptsGzip(request);
  const object = await bucket.get(`${OBJECT_PREFIX}${target.state}.srsl${gzip ? '.gz' : ''}`);
  if (!object) return 'not_found';
  headers.set('content-type', 'application/octet-stream');
  headers.set('cache-control', PACK_CACHE);
  headers.set('etag', object.httpEtag);
  headers.set('content-length', String(object.size));
  if (gzip) {
    headers.set('content-encoding', 'gzip');
    // Already compressed: send the bytes as stored instead of compressing again.
    return new Response(object.body, { headers, encodeBody: 'manual' } as ResponseInit);
  }
  return new Response(object.body, { headers });
}
