import { haversineMeters } from './geo';
import type { LatLng, Place, PlaceSource } from './types';

const SOURCES: readonly PlaceSource[] = ['overture', 'tomtom'];

const INVALID = 'Invalid Pelias response';

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v : undefined;
}

/**
 * Maps a Pelias GeoJSON FeatureCollection (autocomplete, search or reverse) to places.
 * Features without a valid point or any name are skipped. `category` is the first Pelias category
 * when present, otherwise the layer (venue, address, street, neighbourhood, ...). Business search
 * answers also carry `source` (`overture` or `tomtom`; anything else is ignored) and `address`.
 * Throws `TypeError('Invalid Pelias response')` when the payload is not a FeatureCollection.
 */
export function parsePeliasFeatures(json: unknown): Place[] {
  let data = json;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data) as unknown;
    } catch {
      throw new TypeError(INVALID);
    }
  }
  if (!isObject(data) || !Array.isArray(data.features)) throw new TypeError(INVALID);

  const places: Place[] = [];
  for (const f of data.features) {
    if (!isObject(f) || !isObject(f.geometry) || f.geometry.type !== 'Point') continue;
    const coords = f.geometry.coordinates;
    if (!Array.isArray(coords)) continue;
    const [lon, lat] = coords as unknown[];
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) continue;
    const props = isObject(f.properties) ? f.properties : {};
    const name = str(props.name) ?? str(props.label);
    if (!name) continue;
    const place: Place = {
      id: str(props.gid) ?? str(props.id) ?? `${lat},${lon}`,
      name,
      label: str(props.label) ?? name,
      lat,
      lon,
    };
    const categories = Array.isArray(props.category) ? props.category : [];
    const category = str(categories[0]) ?? str(props.layer);
    if (category) place.category = category;
    const source = SOURCES.find((s) => s === props.source);
    if (source) place.source = source;
    const address = str(props.address);
    if (address) place.address = address;
    places.push(place);
  }
  return places;
}

/**
 * Coarsens a coordinate before it leaves the device (search focus bias). Two decimals is about
 * 1.1 km of latitude. `decimals` is clamped to an integer in [0, 6].
 */
export function roundForPrivacy(p: LatLng, decimals = 2): LatLng {
  const d = Math.min(6, Math.max(0, Math.floor(Number.isFinite(decimals) ? decimals : 2)));
  const f = 10 ** d;
  return { lat: Math.round(p.lat * f) / f, lon: Math.round(p.lon * f) / f };
}

export interface PlaceDistance {
  place: Place;
  /** Straight-line distance from the point given to {@link placesByDistance}. */
  distanceMeters: number;
}

/**
 * Places with their straight-line distance from `from`, nearest first (ties keep their order).
 * Category search sends only a rounded point, so the phone measures from its precise position.
 */
export function placesByDistance(places: readonly Place[], from: LatLng): PlaceDistance[] {
  return places
    .map((place) => ({ place, distanceMeters: haversineMeters(from, place) }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}
