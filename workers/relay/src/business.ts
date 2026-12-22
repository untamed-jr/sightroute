/**
 * `GET /v1/business`: businesses whose name matches the search text, near the user.
 *
 * Answered only from Sightroute's own copy of Overture Maps Places in R2 (`placesIndex.ts`, built
 * by tools/places), so no third party sees these searches.
 *
 * Without the `PLACES` binding the endpoint does not exist (404, as before it was added), so a
 * relay deployed without the bucket behaves exactly as it did.
 *
 * Every feature carries `source: "overture"`, so the app can show the right credit.
 */

import { expandId } from './placesFormat';
import { searchIndex, type IndexBucket, type IndexHit } from './placesIndex';
import { businessParams } from './sanitize';

export interface BusinessConfig {
  /** R2 bucket with the Overture index (wrangler.toml `[[r2_buckets]]`). No endpoint without it. */
  PLACES?: IndexBucket;
  /** Key prefix of the index in the bucket. Default {@link DEFAULT_PREFIX}. */
  PLACES_PREFIX?: string;
}

export const DEFAULT_PREFIX = 'v1/';

type Json = Record<string, unknown>;

export type BusinessResult =
  { kind: 'ok'; body: string } | { kind: 'unavailable' } | { kind: 'no_index' };

function joinParts(parts: (string | undefined)[]): string {
  return parts.filter((p) => p && p.trim() !== '').join(', ');
}

/** "123 Main St, Springfield, IL 62701", from whichever parts the record has. */
function overtureAddress(hit: IndexHit): string {
  const r = hit.record;
  const stateZip = [r.state, r.postcode].filter(Boolean).join(' ');
  return joinParts([r.street, r.city, stateZip]);
}

function overtureFeature(hit: IndexHit): Json {
  const r = hit.record;
  const address = overtureAddress(hit);
  const properties: Json = {
    gid: `overture:${expandId(r.id)}`,
    source: 'overture',
    layer: 'venue',
    name: r.name,
    label: joinParts([r.name, address]),
  };
  if (address) properties.address = address;
  if (r.category) properties.category = [r.category];
  if (r.phone) properties.phone = r.phone;
  if (r.website) properties.website = r.website;
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
    properties,
  };
}

/**
 * The business search answer for raw client parameters, best match first. Throws `InputError` for
 * bad input. `unavailable` when the index could not be read.
 */
export async function searchBusinesses(
  env: BusinessConfig,
  query: URLSearchParams,
): Promise<BusinessResult> {
  const checked = businessParams(query);
  const bucket = env.PLACES;
  if (!bucket) return { kind: 'no_index' };
  const text = checked.get('text') ?? '';
  const lat = Number(checked.get('lat'));
  const lon = Number(checked.get('lon'));

  let hits: IndexHit[];
  try {
    hits = await searchIndex(bucket, env.PLACES_PREFIX ?? DEFAULT_PREFIX, text, lat, lon);
  } catch {
    return { kind: 'unavailable' };
  }
  return {
    kind: 'ok',
    body: JSON.stringify({ type: 'FeatureCollection', features: hits.map(overtureFeature) }),
  };
}
