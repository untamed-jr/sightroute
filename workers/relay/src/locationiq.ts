/**
 * Search failover to LocationIQ (https://docs.locationiq.com/, OpenAPI 3.0 spec 1.5.1, read Dec
 * 2026). Used only when Geoapify is out of credits or down (`failover.ts`), and only with
 * `LOCATIONIQ_API_KEY` set. Free plan: 5,000 requests a day, 2 a second, 60 a minute; commercial
 * use needs the link-back "Search by LocationIQ.com" (pricing page FAQ). Free accounts may cache
 * request-response pairs for up to 48 hours, so the relay's one-hour search cache stays within
 * their terms.
 *
 * - autocomplete: `api.locationiq.com/v1/autocomplete`;
 * - search and place-name search: `us1.locationiq.com/v1/search` (US region);
 * - reverse: `us1.locationiq.com/v1/reverse`.
 *
 * Every request is rebuilt from the parameters `sanitize.ts` already checked and rounded, with the
 * same US filter (`countrycodes=us`, and US-only results kept) and language (`en` or `es`). The
 * answers become the same Pelias-like features Geoapify's do. Category search has no free
 * equivalent the relay can rely on (Nearby is a beta whose free-plan status is not documented),
 * so it stays Geoapify only.
 */

import { GEOCODE_LIMIT, PLACE_NAME_RADIUS_METERS, PLACES_LIMIT } from './geoapify';
import { inUs } from './sanitize';
import { requestUpstream, type UpstreamResult } from './upstream';

export const LOCATIONIQ_AUTOCOMPLETE_BASE = 'https://api.locationiq.com/v1';
export const LOCATIONIQ_BASE = 'https://us1.locationiq.com/v1';

/** Half the side of the box search and autocomplete prefer around the (rounded) bias point. */
export const BIAS_BOX_KM = 50;

const KM_PER_DEGREE = 111.32;

export type LocationiqEndpoint = 'autocomplete' | 'search' | 'reverse';

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function fixed(v: number): string {
  const s = v.toFixed(4);
  return s === '-0.0000' ? '0.0000' : s;
}

/**
 * A `viewbox` of `km` either side of a point: `min_lon,min_lat,max_lon,max_lat`, 4 decimals.
 * Built from the point the sanitizer already rounded to 0.01°.
 */
export function viewbox(lat: number, lon: number, km: number): string {
  const dLat = km / KM_PER_DEGREE;
  const dLon = km / (KM_PER_DEGREE * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  const s = Math.max(-90, lat - dLat);
  const n = Math.min(90, lat + dLat);
  const w = Math.max(-180, lon - dLon);
  const e = Math.min(180, lon + dLon);
  return [w, s, e, n].map(fixed).join(',');
}

function language(checked: URLSearchParams): 'en' | 'es' {
  return checked.get('lang') === 'es' ? 'es' : 'en';
}

function point(
  checked: URLSearchParams,
  latName: string,
  lonName: string,
): [number, number] | null {
  const lat = checked.get(latName);
  const lon = checked.get(lonName);
  if (lat === null || lon === null) return null;
  return [Number(lat), Number(lon)];
}

/**
 * The LocationIQ URL for a checked autocomplete, search or reverse query (see the module comment).
 * The bias becomes a preferred `viewbox` of {@link BIAS_BOX_KM} around the rounded point, not a
 * bound, as Geoapify's proximity bias is.
 */
export function locationiqGeocodeUrl(
  key: string,
  endpoint: LocationiqEndpoint,
  checked: URLSearchParams,
): URL {
  if (endpoint === 'reverse') {
    const url = new URL(`${LOCATIONIQ_BASE}/reverse`);
    const out = url.searchParams;
    out.set('lat', checked.get('point.lat') ?? '');
    out.set('lon', checked.get('point.lon') ?? '');
    out.set('format', 'json');
    out.set('addressdetails', '1');
    out.set('normalizecity', '1');
    out.set('accept-language', language(checked));
    out.set('key', key);
    return url;
  }
  const autocomplete = endpoint === 'autocomplete';
  const url = new URL(
    autocomplete ? `${LOCATIONIQ_AUTOCOMPLETE_BASE}/autocomplete` : `${LOCATIONIQ_BASE}/search`,
  );
  const out = url.searchParams;
  out.set('q', checked.get('text') ?? '');
  if (!autocomplete) {
    out.set('format', 'json');
    out.set('addressdetails', '1');
    out.set('normalizecity', '1');
  }
  out.set('countrycodes', 'us');
  out.set('limit', String(GEOCODE_LIMIT));
  out.set('accept-language', language(checked));
  // Autocomplete leaves duplicates in unless asked; search removes them by default.
  if (autocomplete) out.set('dedupe', '1');
  const bias = point(checked, 'focus.point.lat', 'focus.point.lon');
  if (bias) out.set('viewbox', viewbox(bias[0], bias[1], BIAS_BOX_KM));
  out.set('key', key);
  return url;
}

/**
 * The place-name search (`/v1/placename`) as a LocationIQ search bounded to a box of
 * `PLACE_NAME_RADIUS_METERS` either side of the rounded point, {@link PLACES_LIMIT} results.
 */
export function locationiqPlaceNameUrl(key: string, checked: URLSearchParams): URL {
  const url = new URL(`${LOCATIONIQ_BASE}/search`);
  const out = url.searchParams;
  const [lat, lon] = point(checked, 'lat', 'lon') ?? [0, 0];
  out.set('q', checked.get('text') ?? '');
  out.set('format', 'json');
  out.set('addressdetails', '1');
  out.set('normalizecity', '1');
  out.set('countrycodes', 'us');
  out.set('limit', String(PLACES_LIMIT));
  out.set('accept-language', language(checked));
  out.set('viewbox', viewbox(lat, lon, PLACE_NAME_RADIUS_METERS / 1000));
  out.set('bounded', '1');
  out.set('key', key);
  return url;
}

/** Result classes of businesses, venues and landmarks: Pelias' `venue` layer, as for Geoapify. */
const VENUE_CLASSES = new Set([
  'aeroway',
  'amenity',
  'club',
  'craft',
  'emergency',
  'healthcare',
  'historic',
  'leisure',
  'man_made',
  'office',
  'shop',
  'sport',
  'tourism',
]);

/** `place` types to Pelias layers. */
const PLACE_LAYERS: Record<string, string> = {
  city: 'locality',
  town: 'locality',
  village: 'locality',
  hamlet: 'locality',
  municipality: 'locality',
  borough: 'borough',
  suburb: 'neighbourhood',
  quarter: 'neighbourhood',
  neighbourhood: 'neighbourhood',
  county: 'county',
  state: 'region',
  country: 'country',
  postcode: 'postalcode',
  house: 'address',
  building: 'address',
};

function layer(
  cls: string | undefined,
  type: string | undefined,
  address: Json,
): string | undefined {
  if (cls && VENUE_CLASSES.has(cls)) return 'venue';
  if (cls === 'place' && type) return PLACE_LAYERS[type];
  if (cls === 'highway') return 'street';
  if (cls === 'building') return 'address';
  if (cls === 'boundary') {
    if (text(address.city) ?? text(address.town) ?? text(address.village)) return 'locality';
    if (text(address.county)) return 'county';
    if (text(address.state)) return 'region';
  }
  return undefined;
}

/**
 * Address parts that are never a place's own name. Nominatim-style answers list the address from
 * the most specific part, so when the first key is none of these (`attraction`, `cafe`, ...), it
 * is the named place itself: what a reverse answer, which has no `class`, says about a business.
 */
const ADDRESS_PARTS = new Set([
  'house_number',
  'house_name',
  'road',
  'neighbourhood',
  'quarter',
  'suburb',
  'borough',
  'city_district',
  'city',
  'town',
  'village',
  'hamlet',
  'municipality',
  'county',
  'state_district',
  'state',
  'region',
  'postcode',
  'country',
  'country_code',
  'residential',
  'commercial',
  'industrial',
  'retail',
  'farm',
  'isolated_dwelling',
  'croft',
  'locality',
  'city_block',
  'subdivision',
]);

function firstPartName(address: Json): string | undefined {
  const first = Object.keys(address)[0];
  return first !== undefined && !ADDRESS_PARTS.has(first) ? text(address[first]) : undefined;
}

function streetLine(address: Json): string | undefined {
  const road = text(address.road);
  const number = text(address.house_number);
  if (road && number) return `${number} ${road}`;
  return road;
}

function cityOf(address: Json): string | undefined {
  return (
    text(address.city) ??
    text(address.town) ??
    text(address.village) ??
    text(address.hamlet) ??
    text(address.suburb)
  );
}

/** The app is US-only, so the trailing country adds nothing to a label. */
function withoutCountry(s: string): string {
  return s.replace(/,\s*(?:United States(?: of America)?|USA)$/, '');
}

function peliasFeature(result: unknown): Json | null {
  if (!isObject(result)) return null;
  const lat = Number(result.lat);
  const lon = Number(result.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const address = isObject(result.address) ? result.address : {};
  const country = text(address.country_code)?.toLowerCase();
  if (country !== undefined ? country !== 'us' : !inUs(lat, lon)) return null;

  const cls = text(result.class);
  const type = text(result.type);
  const displayName = text(result.display_name);
  const street = streetLine(address);
  // A named place's name is in `address.name`, `address[type]` or the first address part.
  const ownName =
    text(address.name) ?? (type ? text(address[type]) : undefined) ?? firstPartName(address);
  const name =
    ownName ?? street ?? text(result.display_place) ?? displayName?.split(',')[0]?.trim();
  if (!name) return null;

  const region = [text(address.state), text(address.postcode)].filter(Boolean).join(' ');
  const parts = [name, street, cityOf(address), region].filter(
    (p, i, all): p is string => !!p && all.indexOf(p) === i,
  );
  const label = parts.length > 1 ? parts.join(', ') : withoutCountry(displayName ?? name);

  const properties: Json = { name, label };
  const id = text(result.place_id);
  if (id) properties.gid = `locationiq:${id}`;
  const l =
    layer(cls, type, address) ??
    (cls === undefined && firstPartName(address) ? 'venue' : undefined);
  if (l) properties.layer = l;
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties };
}

/**
 * Turns a LocationIQ answer (an array, or one object from reverse) into the Pelias-like
 * FeatureCollection core reads: US results only, each with `name`, a short `label` (name, street,
 * city, state and ZIP), `gid` and `layer`. Everything else (OSM ids, bounding boxes, importance,
 * the licence URL) is dropped.
 */
export function locationiqToPelias(body: string): UpstreamResult {
  let data: unknown;
  try {
    data = JSON.parse(body) as unknown;
  } catch {
    return { kind: 'unavailable' };
  }
  const results = Array.isArray(data) ? data : isObject(data) && !('error' in data) ? [data] : null;
  if (!results) return { kind: 'unavailable' };
  const features = results.map(peliasFeature).filter((f): f is Json => f !== null);
  return { kind: 'ok', body: JSON.stringify({ type: 'FeatureCollection', features }) };
}

const NO_RESULTS = JSON.stringify({ type: 'FeatureCollection', features: [] });

/**
 * Calls LocationIQ and classifies the answer: 2xx is translated; 404 ("Unable to geocode") is no
 * results; 400 is `rejected` (the app shows no results, as for Geoapify); anything else (401,
 * 403, 429 at any of its limits, 5xx, a timeout) is `unavailable`, the app's "busy". LocationIQ's
 * failures never rest Geoapify or LocationIQ itself: the next request tries again.
 */
export async function callLocationiq(url: URL, timeoutMs: number): Promise<UpstreamResult> {
  const raw = await requestUpstream(url, undefined, { timeoutMs });
  if (raw.kind === 'failed') return { kind: 'unavailable' };
  if (raw.status >= 200 && raw.status < 300) return locationiqToPelias(raw.text);
  if (raw.status === 404) return { kind: 'ok', body: NO_RESULTS };
  if (raw.status === 400) return { kind: 'rejected' };
  return { kind: 'unavailable' };
}
