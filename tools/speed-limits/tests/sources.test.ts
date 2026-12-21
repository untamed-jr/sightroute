import { describe, expect, it } from 'vitest';

import {
  BBOX_PAD_DEG,
  GEOFABRIK_FAILURE_LIMIT,
  OSMFR_STATE_FILES,
  paddedBbox,
  shouldTryGeofabrik,
  sourcesFor,
  STATE_BBOX,
  STATE_REGION,
} from '../src/sources';
import { US_STATES } from '../src/states';

const CENSUS: Record<string, string[]> = {
  'us-northeast': ['CT', 'ME', 'MA', 'NH', 'NJ', 'NY', 'PA', 'RI', 'VT'],
  'us-midwest': ['IL', 'IN', 'IA', 'KS', 'MI', 'MN', 'MO', 'NE', 'ND', 'OH', 'SD', 'WI'],
  'us-south': [
    'AL',
    'AR',
    'DE',
    'DC',
    'FL',
    'GA',
    'KY',
    'LA',
    'MD',
    'MS',
    'NC',
    'OK',
    'SC',
    'TN',
    'TX',
    'VA',
    'WV',
  ],
  'us-west': ['AZ', 'CA', 'CO', 'ID', 'MT', 'NV', 'NM', 'OR', 'UT', 'WA', 'WY'],
};

describe('state to region', () => {
  it('follows the Census regions, with Alaska and Hawaii in none', () => {
    for (const s of US_STATES) {
      const expected = Object.entries(CENSUS).find(([, codes]) => codes.includes(s.code))?.[0];
      expect(STATE_REGION[s.slug], s.slug).toBe(expected);
    }
    expect(STATE_REGION.alaska).toBeUndefined();
    expect(STATE_REGION.hawaii).toBeUndefined();
    expect(Object.keys(STATE_REGION)).toHaveLength(49);
  });

  it('has only real slugs, and a bbox for every state with a region', () => {
    const slugs = new Set(US_STATES.map((s) => s.slug));
    for (const k of Object.keys(STATE_REGION)) expect(slugs.has(k), k).toBe(true);
    expect(Object.keys(STATE_BBOX).sort()).toEqual(Object.keys(STATE_REGION).sort());
    for (const [slug, [w, s, e, n]] of Object.entries(STATE_BBOX)) {
      expect(w, slug).toBeLessThan(e);
      expect(s, slug).toBeLessThan(n);
      expect(w, slug).toBeGreaterThan(-125);
      expect(e, slug).toBeLessThan(-66);
      expect(s, slug).toBeGreaterThan(24);
      expect(n, slug).toBeLessThan(49.5);
    }
  });

  it('publishes state files only for states in their region', () => {
    expect(OSMFR_STATE_FILES.size).toBe(10);
    for (const slug of OSMFR_STATE_FILES) expect(STATE_REGION[slug], slug).toBeDefined();
  });

  it('pads the bbox on every side', () => {
    expect(paddedBbox('delaware')).toEqual(
      [
        -75.79 - BBOX_PAD_DEG,
        38.451 - BBOX_PAD_DEG,
        -75.051 + BBOX_PAD_DEG,
        39.839 + BBOX_PAD_DEG,
      ].map((v) => Math.round(v * 1000) / 1000),
    );
    expect(paddedBbox('alaska')).toBeUndefined();
  });
});

describe('source selection', () => {
  it('tries Geofabrik, then the openstreetmap.fr state file, then the region', () => {
    expect(sourcesFor('texas')).toEqual([
      {
        kind: 'geofabrik',
        url: 'https://download.geofabrik.de/north-america/us/texas-latest.osm.pbf',
      },
      {
        kind: 'osmfr-state',
        url: 'https://download.openstreetmap.fr/extracts/north-america/us-south/texas-latest.osm.pbf',
      },
      {
        kind: 'osmfr-region',
        region: 'us-south',
        url: 'https://download.openstreetmap.fr/extracts/north-america/us-south.osm.pbf',
        md5Url: 'https://download.openstreetmap.fr/extracts/north-america/us-south.osm.pbf.md5',
        bbox: paddedBbox('texas'),
      },
    ]);
  });

  it('goes straight from Geofabrik to the region when openstreetmap.fr has no state file', () => {
    expect(sourcesFor('delaware').map((s) => s.kind)).toEqual(['geofabrik', 'osmfr-region']);
    expect(sourcesFor('vermont').at(-1)).toMatchObject({ region: 'us-northeast' });
    expect(sourcesFor('district-of-columbia').at(-1)).toMatchObject({ region: 'us-south' });
  });

  it('has only Geofabrik for Alaska and Hawaii, even after Geofabrik keeps failing', () => {
    for (const slug of ['alaska', 'hawaii']) {
      for (const geofabrikFailures of [0, GEOFABRIK_FAILURE_LIMIT + 5]) {
        expect(sourcesFor(slug, { geofabrikFailures }).map((s) => s.kind)).toEqual(['geofabrik']);
      }
    }
  });

  it('skips Geofabrik after enough failures in a row', () => {
    expect(shouldTryGeofabrik(0)).toBe(true);
    expect(shouldTryGeofabrik(GEOFABRIK_FAILURE_LIMIT - 1)).toBe(true);
    expect(shouldTryGeofabrik(GEOFABRIK_FAILURE_LIMIT)).toBe(false);
    expect(
      sourcesFor('ohio', { geofabrikFailures: GEOFABRIK_FAILURE_LIMIT }).map((s) => s.kind),
    ).toEqual(['osmfr-region']);
    expect(
      sourcesFor('new-york', { geofabrikFailures: GEOFABRIK_FAILURE_LIMIT }).map((s) => s.kind),
    ).toEqual(['osmfr-state', 'osmfr-region']);
  });

  it('gives every state and DC at least one source and rejects anything else', () => {
    for (const s of US_STATES) expect(sourcesFor(s.slug).length, s.slug).toBeGreaterThan(0);
    expect(() => sourcesFor('atlantis')).toThrow(/not a US state/);
  });
});
