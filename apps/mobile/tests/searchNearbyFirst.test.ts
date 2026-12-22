import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LatLng, Place } from '@sightroute/core';

import { mergeBusinessResults } from '../src/routing/businessSearch';
import { clearNameMatchCache, nearbyFirst } from '../src/routing/nameMatches';
import { searchPlaces } from '../src/routing/searchPlaces';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

const SF: LatLng = { lat: 37.7765, lon: -122.4172 };
const NYC: LatLng = { lat: 40.7128, lon: -74.006 };

let n = 0;
const at = (name: string, lat: number, lon: number, extra: Partial<Place> = {}): Place => ({
  id: `p${n++}`,
  name,
  label: name,
  lat,
  lon,
  ...extra,
});

// What the first screenshot run listed for "library" in downtown San Francisco.
const NC_1 = at('Library', 35.78, -78.64, { category: 'education.library' });
const NC_2 = at('Library', 36.07, -79.79, { category: 'venue' });
const LIBRARY_PA = at('Library', 40.29, -80.02, { category: 'populated_place.village' });
const SF_MAIN = at('San Francisco Public Library', 37.7791, -122.4157, {
  category: 'library',
  source: 'overture',
});
const SF_LAW = at('San Francisco Law Library', 37.7804, -122.4188, {
  category: 'library',
  source: 'overture',
});
const SF_GEOCODED = at('Chinatown Library', 37.795, -122.41, { category: 'education.library' });

const GOLDEN_GATE = at('Golden Gate Bridge', 37.8199, -122.4783, { category: 'tourism.sights' });
const AUSTIN = at('Austin', 30.2672, -97.7431, { category: 'populated_place.city' });
const AUSTIN_LAW = at('Austin Law Group', 37.79, -122.4, {
  category: 'lawyer',
  source: 'overture',
});

describe('far-away places with the typed name', () => {
  it('go below the nearby ones: "library" in San Francisco', () => {
    expect(mergeBusinessResults('library', [SF_MAIN, SF_LAW], [NC_1, NC_2], SF)).toEqual([
      SF_MAIN,
      SF_LAW,
      NC_1,
      NC_2,
    ]);
    // While typing, too, and below nearby results from the address search.
    expect(mergeBusinessResults('Librar', [SF_MAIN], [NC_1, SF_GEOCODED, NC_2], SF)).toEqual([
      SF_MAIN,
      SF_GEOCODED,
      NC_1,
      NC_2,
    ]);
  });

  it('go below nearby ones even within the same region, libraries before a bar', () => {
    const bar = at('The Library Bar', 37.7851, -122.4158, { category: 'bar', source: 'overture' });
    const sanJose = at('Library', 37.31, -121.98, { category: 'education.library' });
    const fremont = at('Library', 37.53, -121.97, { category: 'education.library' });
    expect(mergeBusinessResults('library', [bar, SF_MAIN], [sanJose, fremont], SF)).toEqual([
      SF_MAIN,
      bar,
      sanJose,
      fremont,
    ]);
  });

  it('a chain found in several towns goes below its nearest store', () => {
    const store = at('Target', 37.7843, -122.4036, {
      category: 'department_store',
      source: 'overture',
    });
    const daly = at('Target', 37.67, -122.47, { category: 'commercial' });
    const oakland = at('Target', 37.83, -122.29, { category: 'commercial' });
    expect(mergeBusinessResults('target', [store], [daly, oakland], SF)[0]).toBe(store);
  });

  it('leave a landmark in town on top', () => {
    const cafe = at('Golden Gate Bridge Cafe', 37.8078, -122.4749, {
      category: 'cafe',
      source: 'overture',
    });
    expect(mergeBusinessResults('Golden Gate Bridge', [cafe], [GOLDEN_GATE], SF)[0]).toBe(
      GOLDEN_GATE,
    );
  });

  it('go below nearby libraries even when the far place is a town called Library', () => {
    expect(mergeBusinessResults('library', [SF_MAIN], [LIBRARY_PA], SF)).toEqual([
      SF_MAIN,
      LIBRARY_PA,
    ]);
  });

  it('keep their order without a location, or when nothing nearby matches', () => {
    expect(mergeBusinessResults('library', [SF_MAIN], [NC_1])).toEqual([NC_1, SF_MAIN]);
    const found = [NC_1, NC_2];
    expect(nearbyFirst('library', found, SF)).toBe(found);
    expect(nearbyFirst('library', found, { lat: NaN, lon: 0 })).toBe(found);
  });
});

describe('places meant from far away stay on top', () => {
  it('a landmark: "Golden Gate Bridge" from New York', () => {
    const near = [
      at('Golden Gate Deli', 40.71, -74, { category: 'deli', source: 'overture' }),
      at('Brooklyn Bridge', 40.7061, -73.9969, { category: 'bridge', source: 'overture' }),
    ];
    expect(mergeBusinessResults('Golden Gate Bridge', near, [GOLDEN_GATE], NYC)[0]).toBe(
      GOLDEN_GATE,
    );
  });

  it('a city: "Austin", over nearby businesses with the word in their name', () => {
    expect(mergeBusinessResults('Austin', [AUSTIN_LAW], [AUSTIN], SF)).toEqual([
      AUSTIN,
      AUSTIN_LAW,
    ]);
  });

  it('a city with its state: "Austin TX"', () => {
    expect(mergeBusinessResults('Austin TX', [], [AUSTIN], SF)).toEqual([AUSTIN]);
    const nearby = at('Austin Street', 37.77, -122.4, { category: 'street' });
    expect(mergeBusinessResults('Austin TX', [], [AUSTIN, nearby], SF)).toEqual([AUSTIN, nearby]);
  });

  it('a full street address', () => {
    const query = '1600 Pennsylvania Ave NW, Washington, DC';
    const far = at('1600 Pennsylvania Avenue NW', 38.8977, -77.0365, { category: 'address' });
    const nearby = at('1600 Pennsylvania Avenue', 37.756, -122.393, { category: 'address' });
    expect(mergeBusinessResults(query, [SF_MAIN], [far, nearby], SF)).toEqual([
      far,
      nearby,
      SF_MAIN,
    ]);
  });
});

describe('searchPlaces', () => {
  beforeEach(() => clearNameMatchCache());

  type Lookup = (text: string, near?: LatLng, signal?: AbortSignal) => Promise<Place[]>;
  const client = (found: Place[], businesses: Place[] | null, named: Place[] = []) => ({
    autocomplete: jest.fn<Lookup>(async () => found),
    search: jest.fn<Lookup>(async () => found),
    placesByName: jest.fn<Lookup>(async () => named),
    businesses: jest.fn(async () => businesses),
  });

  it('lists nearby places first, with and without business search', async () => {
    const both = client([NC_1, NC_2], [SF_MAIN]);
    expect(await searchPlaces('library', { near: SF, client: both })).toEqual([
      SF_MAIN,
      NC_1,
      NC_2,
    ]);
    const geocoderOnly = client([NC_1, SF_GEOCODED], null);
    expect(await searchPlaces('library', { near: SF, client: geocoderOnly })).toEqual([
      SF_GEOCODED,
      NC_1,
    ]);
  });

  it('still looks nearby when the only match is in another state', async () => {
    const c = client([NC_1], [], [SF_GEOCODED]);
    expect(await searchPlaces('library', { full: true, near: SF, client: c })).toEqual([
      SF_GEOCODED,
      NC_1,
    ]);
    expect(c.placesByName).toHaveBeenCalledTimes(1);
  });

  it('keeps a distant landmark first after that nearby lookup', async () => {
    const deli = at('Golden Gate Deli', 40.71, -74, { category: 'catering.restaurant' });
    const c = client([GOLDEN_GATE], [], [deli]);
    const places = await searchPlaces('Golden Gate Bridge', { full: true, near: NYC, client: c });
    expect(places[0]).toBe(GOLDEN_GATE);
  });
});
