/**
 * Where each state's OpenStreetMap extract comes from, in order of preference:
 *
 * 1. Geofabrik's state extract (`north-america/us/{slug}-latest.osm.pbf`).
 * 2. openstreetmap.fr's state extract, for the ten states it publishes one for.
 * 3. A cut from openstreetmap.fr's US region extract (Census regions), by the state's bbox
 *    padded by {@link BBOX_PAD_DEG}. The pack then also holds some roads of neighbouring states.
 *
 * Alaska and Hawaii are in no openstreetmap.fr region (only north-america, about 21 GB, which
 * doesn't fit on a GitHub runner), so they come from Geofabrik only.
 *
 * Pure data and selection logic; the downloads are in `fetch.ts`.
 */
import { stateBySlug } from './states';

export const GEOFABRIK_US = 'https://download.geofabrik.de/north-america/us';
export const OSMFR_NORTH_AMERICA = 'https://download.openstreetmap.fr/extracts/north-america';

/** After this many Geofabrik failures in a row, the rest of the run skips Geofabrik. */
export const GEOFABRIK_FAILURE_LIMIT = 3;

/** Degrees added on every side of a state's bbox when it is cut from a region. */
export const BBOX_PAD_DEG = 0.1;

/** openstreetmap.fr's US regions, which follow the US Census Bureau's four regions. */
export type OsmFrRegion = 'us-midwest' | 'us-northeast' | 'us-south' | 'us-west';

export const OSMFR_REGIONS: readonly OsmFrRegion[] = [
  'us-midwest',
  'us-northeast',
  'us-south',
  'us-west',
];

/**
 * Census regions by state slug. Alaska and Hawaii are Census "West" but are not in
 * openstreetmap.fr's us-west extract (its polygon stops at the lower 48), so they have none.
 * Checked against openstreetmap.fr's region polygons (`polygons/north-america/us-*.poly`).
 */
export const STATE_REGION: Readonly<Record<string, OsmFrRegion | undefined>> = {
  // Northeast
  connecticut: 'us-northeast',
  maine: 'us-northeast',
  massachusetts: 'us-northeast',
  'new-hampshire': 'us-northeast',
  'new-jersey': 'us-northeast',
  'new-york': 'us-northeast',
  pennsylvania: 'us-northeast',
  'rhode-island': 'us-northeast',
  vermont: 'us-northeast',
  // Midwest
  illinois: 'us-midwest',
  indiana: 'us-midwest',
  iowa: 'us-midwest',
  kansas: 'us-midwest',
  michigan: 'us-midwest',
  minnesota: 'us-midwest',
  missouri: 'us-midwest',
  nebraska: 'us-midwest',
  'north-dakota': 'us-midwest',
  ohio: 'us-midwest',
  'south-dakota': 'us-midwest',
  wisconsin: 'us-midwest',
  // South
  alabama: 'us-south',
  arkansas: 'us-south',
  delaware: 'us-south',
  'district-of-columbia': 'us-south',
  florida: 'us-south',
  georgia: 'us-south',
  kentucky: 'us-south',
  louisiana: 'us-south',
  maryland: 'us-south',
  mississippi: 'us-south',
  'north-carolina': 'us-south',
  oklahoma: 'us-south',
  'south-carolina': 'us-south',
  tennessee: 'us-south',
  texas: 'us-south',
  virginia: 'us-south',
  'west-virginia': 'us-south',
  // West (lower 48 only)
  arizona: 'us-west',
  california: 'us-west',
  colorado: 'us-west',
  idaho: 'us-west',
  montana: 'us-west',
  nevada: 'us-west',
  'new-mexico': 'us-west',
  oregon: 'us-west',
  utah: 'us-west',
  washington: 'us-west',
  wyoming: 'us-west',
};

/** The states openstreetmap.fr publishes on their own, under `{region}/{slug}-latest.osm.pbf`. */
export const OSMFR_STATE_FILES: ReadonlySet<string> = new Set([
  'california',
  'colorado',
  'florida',
  'georgia',
  'illinois',
  'michigan',
  'new-york',
  'north-carolina',
  'texas',
  'virginia',
]);

export type Bbox = readonly [west: number, south: number, east: number, north: number];

/**
 * Unpadded bbox of each state in its region, in degrees, from the US Census Bureau's 2017
 * cartographic state boundaries (public domain) as redistributed in `us-atlas` 3.0.1
 * (`states-10m.json`), rounded to 0.001°.
 */
export const STATE_BBOX: Readonly<Record<string, Bbox>> = {
  alabama: [-88.475, 30.223, -84.892, 35.008],
  arizona: [-114.813, 31.332, -109.045, 37.004],
  arkansas: [-94.619, 33.004, -89.655, 36.5],
  california: [-124.411, 32.534, -114.134, 42.01],
  colorado: [-109.059, 36.993, -102.042, 41.002],
  connecticut: [-73.726, 40.985, -71.788, 42.051],
  delaware: [-75.79, 38.451, -75.051, 39.839],
  'district-of-columbia': [-77.118, 38.792, -76.91, 38.994],
  florida: [-87.635, 24.515, -80.033, 31.001],
  georgia: [-85.607, 30.359, -80.844, 35.001],
  idaho: [-117.243, 41.988, -111.044, 49.001],
  illinois: [-91.515, 36.97, -87.495, 42.509],
  indiana: [-88.098, 37.772, -84.785, 41.761],
  iowa: [-96.633, 40.378, -90.14, 43.5],
  kansas: [-102.053, 36.993, -94.591, 40.003],
  kentucky: [-89.573, 36.497, -81.967, 39.146],
  louisiana: [-94.042, 28.93, -88.816, 33.02],
  maine: [-71.084, 43.059, -66.982, 47.46],
  maryland: [-79.487, 37.917, -75.051, 39.723],
  massachusetts: [-73.507, 41.239, -69.929, 42.887],
  michigan: [-90.416, 41.696, -82.416, 48.191],
  minnesota: [-97.24, 43.499, -89.49, 49.385],
  mississippi: [-91.644, 30.18, -88.098, 34.995],
  missouri: [-95.768, 35.995, -89.099, 40.614],
  montana: [-116.051, 44.358, -104.041, 49.002],
  nebraska: [-104.052, 40, -95.309, 43.001],
  nevada: [-120.007, 35.001, -114.041, 42.002],
  'new-hampshire': [-72.556, 42.697, -70.704, 45.306],
  'new-jersey': [-75.56, 38.928, -73.895, 41.358],
  'new-mexico': [-109.048, 31.332, -103, 37],
  'new-york': [-79.763, 40.502, -71.856, 45.016],
  'north-carolina': [-84.322, 33.851, -75.46, 36.588],
  'north-dakota': [-104.049, 45.935, -96.558, 49.001],
  ohio: [-84.821, 38.405, -80.521, 41.978],
  oklahoma: [-103.004, 33.617, -94.433, 37.002],
  oregon: [-124.554, 41.992, -116.464, 46.268],
  pennsylvania: [-80.521, 39.72, -74.695, 42.27],
  'rhode-island': [-71.86, 41.151, -71.12, 42.019],
  'south-carolina': [-83.349, 32.034, -78.539, 35.215],
  'south-dakota': [-104.059, 42.485, -96.436, 45.945],
  tennessee: [-90.309, 34.983, -81.648, 36.678],
  texas: [-106.647, 25.84, -93.518, 36.501],
  utah: [-114.052, 36.998, -109.041, 42.002],
  vermont: [-73.439, 42.727, -71.494, 45.016],
  virginia: [-83.676, 36.541, -75.241, 39.466],
  washington: [-124.734, 45.544, -116.916, 49.002],
  'west-virginia': [-82.638, 37.202, -77.721, 40.639],
  wisconsin: [-92.889, 42.492, -86.824, 47.077],
  wyoming: [-111.058, 40.995, -104.052, 45.006],
};

/** The bbox a region cut uses: the state's bbox with {@link BBOX_PAD_DEG} on every side. */
export function paddedBbox(slug: string): Bbox | undefined {
  const b = STATE_BBOX[slug];
  if (!b) return undefined;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [
    r(b[0] - BBOX_PAD_DEG),
    r(b[1] - BBOX_PAD_DEG),
    r(b[2] + BBOX_PAD_DEG),
    r(b[3] + BBOX_PAD_DEG),
  ];
}

export type Source =
  | { kind: 'geofabrik'; url: string }
  | { kind: 'osmfr-state'; url: string }
  | {
      kind: 'osmfr-region';
      region: OsmFrRegion;
      /** The region extract (dated name, so it matches its `.md5`). */
      url: string;
      md5Url: string;
      bbox: Bbox;
    };

export function regionUrl(region: OsmFrRegion): { url: string; md5Url: string } {
  const url = `${OSMFR_NORTH_AMERICA}/${region}.osm.pbf`;
  return { url, md5Url: `${url}.md5` };
}

export interface SourceOptions {
  /** Geofabrik failures in a row so far in this run. */
  geofabrikFailures?: number;
}

/** Whether to try Geofabrik at all, given its failures in a row so far in this run. */
export function shouldTryGeofabrik(failuresInARow: number): boolean {
  return failuresInARow < GEOFABRIK_FAILURE_LIMIT;
}

/** The sources to try for a state, best first. Throws for a slug that is not a state or DC. */
export function sourcesFor(slug: string, opts: SourceOptions = {}): Source[] {
  if (!stateBySlug(slug)) throw new Error(`${slug} is not a US state or DC`);
  const out: Source[] = [];
  const region = STATE_REGION[slug];
  const alwaysGeofabrik = region === undefined; // Alaska, Hawaii: there is no other source.
  if (alwaysGeofabrik || shouldTryGeofabrik(opts.geofabrikFailures ?? 0)) {
    out.push({ kind: 'geofabrik', url: `${GEOFABRIK_US}/${slug}-latest.osm.pbf` });
  }
  if (region) {
    if (OSMFR_STATE_FILES.has(slug)) {
      out.push({
        kind: 'osmfr-state',
        url: `${OSMFR_NORTH_AMERICA}/${region}/${slug}-latest.osm.pbf`,
      });
    }
    const bbox = paddedBbox(slug);
    if (bbox) out.push({ kind: 'osmfr-region', region, ...regionUrl(region), bbox });
  }
  return out;
}

/** One-line description of a source for logs and the job summary. */
export function describeSource(s: Source): string {
  if (s.kind === 'geofabrik') return 'Geofabrik';
  if (s.kind === 'osmfr-state') return 'openstreetmap.fr state extract';
  return `openstreetmap.fr ${s.region}, padded bbox ${s.bbox.join(',')}`;
}
