import { describe, expect, it } from 'vitest';
import fixture from './fixtures/pelias-autocomplete.json';
import { parsePeliasFeatures, placesByDistance, roundForPrivacy } from '../src/pelias';

describe('parsePeliasFeatures', () => {
  it('maps name, label, id, category and [lon, lat] coordinates', () => {
    const places = parsePeliasFeatures(fixture);
    expect(places).toHaveLength(4);
    expect(places[0]).toEqual({
      id: 'openstreetmap:venue:way/23826578',
      name: 'Laurelhurst Park',
      label: 'Laurelhurst Park, Portland, OR, USA',
      lat: 45.520117,
      lon: -122.625404,
      category: 'recreation',
    });
    expect(places[1]).toMatchObject({ name: 'Laurelhurst', category: 'neighbourhood' });
    expect(places[3]).toMatchObject({
      name: '3756 Southeast Oak Street',
      label: '3756 Southeast Oak Street, Portland, OR, USA',
      category: 'address',
    });
  });

  it('keeps the source and address of business search results, and only known sources', () => {
    const feature = (source: unknown) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-75.55, 39.74] },
      properties: {
        gid: 'overture:abc',
        name: 'Wawa',
        label: 'Wawa, 5 Market St, Wilmington, DE 19801',
        address: '5 Market St, Wilmington, DE 19801',
        category: ['convenience_store'],
        source,
      },
    });
    const [overture, tomtom, other] = parsePeliasFeatures({
      type: 'FeatureCollection',
      features: [feature('overture'), feature('tomtom'), feature('elsewhere')],
    });
    expect(overture).toEqual({
      id: 'overture:abc',
      name: 'Wawa',
      label: 'Wawa, 5 Market St, Wilmington, DE 19801',
      lat: 39.74,
      lon: -75.55,
      category: 'convenience_store',
      source: 'overture',
      address: '5 Market St, Wilmington, DE 19801',
    });
    expect(tomtom?.source).toBe('tomtom');
    expect(other?.source).toBeUndefined();
  });

  it('accepts a JSON string', () => {
    expect(parsePeliasFeatures(JSON.stringify(fixture))).toHaveLength(4);
  });

  it('returns an empty list for an empty collection', () => {
    expect(parsePeliasFeatures({ type: 'FeatureCollection', features: [] })).toEqual([]);
  });

  it('skips features without a usable point or name', () => {
    const places = parsePeliasFeatures({
      type: 'FeatureCollection',
      features: [
        null,
        { type: 'Feature', properties: { name: 'No geometry' } },
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[0, 0]] },
          properties: { name: 'Line' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: ['x', 1] },
          properties: { name: 'Bad' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [200, 1] },
          properties: { name: 'Out' },
        },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [1, 2] },
          properties: { label: 'Only label' },
        },
      ],
    });
    expect(places).toEqual([
      { id: '2,1', name: 'Only label', label: 'Only label', lat: 2, lon: 1 },
    ]);
  });

  it('throws TypeError on malformed input', () => {
    for (const bad of [null, 'nope', '{', { features: 'x' }, { type: 'Feature' }]) {
      expect(() => parsePeliasFeatures(bad)).toThrow(new TypeError('Invalid Pelias response'));
    }
  });
});

describe('roundForPrivacy', () => {
  it('rounds to 2 decimals by default', () => {
    expect(roundForPrivacy({ lat: 45.512255, lon: -122.653548 })).toEqual({
      lat: 45.51,
      lon: -122.65,
    });
    expect(roundForPrivacy({ lat: 45.516, lon: -122.656 })).toEqual({ lat: 45.52, lon: -122.66 });
  });

  it('supports other precisions', () => {
    expect(roundForPrivacy({ lat: 45.512255, lon: -122.653548 }, 1)).toEqual({
      lat: 45.5,
      lon: -122.7,
    });
    expect(roundForPrivacy({ lat: 45.512255, lon: -122.653548 }, 0)).toEqual({
      lat: 46,
      lon: -123,
    });
  });

  it('never returns more precision than asked for invalid decimals', () => {
    expect(roundForPrivacy({ lat: 45.512255, lon: -122.653548 }, -3)).toEqual({
      lat: 46,
      lon: -123,
    });
    expect(roundForPrivacy({ lat: 45.512255, lon: -122.653548 }, 2.7)).toEqual({
      lat: 45.51,
      lon: -122.65,
    });
  });
});

describe('placesByDistance', () => {
  const at = (id: string, lat: number, lon: number) => ({ id, name: id, label: id, lat, lon });

  it('sorts places nearest first, with the distance from the given point', () => {
    const from = { lat: 40, lon: -75 };
    const sorted = placesByDistance(
      [at('far', 40.02, -75), at('near', 40.001, -75), at('mid', 40, -75.01)],
      from,
    );
    expect(sorted.map((p) => p.place.id)).toEqual(['near', 'mid', 'far']);
    expect(sorted[0]!.distanceMeters).toBeCloseTo(111, 0);
    expect(sorted[2]!.distanceMeters).toBeCloseTo(2224, -1);
  });

  it('keeps the order of places at the same distance, and handles none', () => {
    const from = { lat: 0, lon: 0 };
    expect(placesByDistance([at('a', 1, 0), at('b', -1, 0)], from).map((p) => p.place.id)).toEqual([
      'a',
      'b',
    ]);
    expect(placesByDistance([], from)).toEqual([]);
  });
});
