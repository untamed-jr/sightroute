import { describe, expect, it } from '@jest/globals';
import { CameraIndex, destinationPoint, type Camera, type LatLng } from '@sightroute/core';

import {
  AGGREGATE_BELOW_ZOOM,
  aggregateCameras,
  bboxFromBounds,
  cameraPointFeatures,
  cameraWedgeFeatures,
  compassWord,
  countNearby,
  facingText,
  needsRefeed,
  osmEditUrl,
  selectViewport,
} from '../src/map/cameraFeatures';
import { CAMERA_GLYPH_IMAGES, cameraLayerStyles } from '../src/map/styles';
import { contrast, evaluate } from './colorHelpers';
import { colors } from '../src/theme/tokens';

const HOME: LatLng = { lat: 37.7749, lon: -122.4194 };

function camAt(id: string, bearing: number, meters: number, type: Camera['type'] = 'alpr'): Camera {
  const p = destinationPoint(HOME, bearing, meters);
  return { id, lat: p.lat, lon: p.lon, type };
}

describe('nearby count', () => {
  const cameras = [
    camAt('osm-n1', 0, 100),
    camAt('osm-n2', 90, 1500, 'speed'),
    camAt('osm-n3', 180, 1600, 'red_light'),
    camAt('osm-n4', 270, 1700),
    camAt('osm-n5', 45, 5000),
  ];
  const index = new CameraIndex(cameras);

  it('counts cameras within 1609 m of the user', () => {
    expect(countNearby(index, HOME, ['alpr', 'speed', 'red_light'])).toBe(3);
  });

  it('counts only the types shown on the map', () => {
    expect(countNearby(index, HOME, ['alpr'])).toBe(1);
    expect(countNearby(index, HOME, [])).toBe(0);
  });
});

describe('viewport selection', () => {
  const cameras: Camera[] = [];
  for (let i = 0; i < 400; i++) cameras.push(camAt(`osm-n${i}`, (i * 37) % 360, 50 + i * 20));
  cameras.push({ id: 'osm-n9999', lat: 40.7128, lon: -74.006, type: 'speed' }); // far away
  const index = new CameraIndex(cameras);
  const view = bboxFromBounds([-122.45, 37.75, -122.39, 37.8]);

  it('maps [west, south, east, north] bounds to a bbox', () => {
    expect(view).toEqual({ minLat: 37.75, minLon: -122.45, maxLat: 37.8, maxLon: -122.39 });
  });

  it('feeds individual cameras around the view when zoomed in', () => {
    const sel = selectViewport(index, view, 14, ['alpr', 'speed', 'red_light']);
    expect(sel.aggregates).toBeUndefined();
    expect(sel.cameras.length).toBeGreaterThan(0);
    expect(sel.cameras.length).toBeLessThanOrEqual(400);
    expect(sel.cameras.some((c) => c.id === 'osm-n9999')).toBe(false);
    // The margin covers more than the view itself.
    expect(sel.covers.minLat).toBeLessThan(view.minLat);
    expect(sel.covers.maxLon).toBeGreaterThan(view.maxLon);
  });

  it('feeds grid counts, not 150k points, when zoomed out', () => {
    const us = bboxFromBounds([-125, 24, -66, 50]);
    const sel = selectViewport(index, us, 4, ['alpr', 'speed', 'red_light']);
    expect(sel.cameras).toEqual([]);
    const total = (sel.aggregates ?? []).reduce((sum, f) => sum + f.properties.n, 0);
    expect(total).toBe(401);
    expect(sel.aggregates?.length).toBeLessThan(10);
  });

  it('keeps grid counts typed by their main type and single cameras as cameras', () => {
    const features = aggregateCameras(
      [
        camAt('osm-n1', 0, 10, 'speed'),
        camAt('osm-n2', 0, 20, 'speed'),
        camAt('osm-n3', 0, 30),
        { id: 'osm-n4', lat: 10, lon: 10, type: 'red_light' },
      ],
      5,
    );
    const cluster = features.find((f) => f.properties.n === 3);
    expect(cluster?.properties).toMatchObject({ type: 'speed', a: 1, s: 2, r: 0 });
    const single = features.find((f) => f.properties.n === 1);
    expect(single?.properties).toMatchObject({ id: 'osm-n4', type: 'red_light' });
  });

  it('selects again only when the view leaves the covered area or the zoom band changes', () => {
    const sel = selectViewport(index, view, 14, ['alpr']);
    expect(needsRefeed(null, view, 14)).toBe(true);
    expect(needsRefeed(sel, view, 15)).toBe(false);
    const panned = { ...view, minLon: view.minLon - 1, maxLon: view.maxLon - 1 };
    expect(needsRefeed(sel, panned, 14)).toBe(true);
    expect(needsRefeed(sel, view, AGGREGATE_BELOW_ZOOM - 1)).toBe(true);

    const zoomedOut = selectViewport(index, view, 6, ['alpr']);
    expect(needsRefeed(zoomedOut, view, 6.8)).toBe(false);
    expect(needsRefeed(zoomedOut, view, 7.1)).toBe(true);
  });
});

describe('features', () => {
  const cams: Camera[] = [
    { id: 'osm-n1', lat: 1, lon: 2, type: 'alpr', directions: [90, 270] },
    { id: 'osm-n2', lat: 1, lon: 2.001, type: 'speed' },
  ];

  it('filters points by visible type and keys them by camera id', () => {
    const points = cameraPointFeatures(cams, ['alpr']);
    expect(points.features).toHaveLength(1);
    expect(points.features[0]?.properties).toEqual({
      id: 'osm-n1',
      type: 'alpr',
      n: 1,
      a: 1,
      s: 0,
      r: 0,
    });
    expect(points.features[0]?.geometry.coordinates).toEqual([2, 1]);
  });

  it('draws one closed wedge per facing direction', () => {
    const wedges = cameraWedgeFeatures(cams, ['alpr', 'speed']);
    expect(wedges.features).toHaveLength(2);
    const ring = wedges.features[0]?.geometry.coordinates[0] ?? [];
    expect(ring[0]).toEqual([2, 1]);
    expect(ring[ring.length - 1]).toEqual([2, 1]);
  });
});

describe('camera detail helpers', () => {
  it('names the facing direction with a compass word', () => {
    expect(compassWord(0)).toBe('north');
    expect(compassWord(44)).toBe('northeast');
    expect(compassWord(181)).toBe('south');
    expect(compassWord(337.6)).toBe('north');
    expect(compassWord(-90)).toBe('west');
    expect(facingText([90, 270, 92])).toBe('east and west');
    expect(facingText([0, 120, 240])).toBe('north, southeast and southwest');
    expect(facingText(undefined)).toBeUndefined();
  });

  it('links to the OSM editor for the camera node', () => {
    expect(osmEditUrl('osm-n17445317')).toBe('https://www.openstreetmap.org/edit?node=17445317');
    expect(osmEditUrl('other-1')).toBe('https://www.openstreetmap.org/edit');
  });
});

describe('camera pin styles', () => {
  it.each(['light', 'dark'] as const)(
    '%s: pins are ringed in the pin ring color, red-light pins in white',
    (scheme) => {
      const styles = cameraLayerStyles(colors[scheme], scheme);
      const ring = styles.cameraCircle?.['circle-stroke-color'];
      expect(evaluate(ring, { type: 'alpr' })).toBe(colors[scheme].pinRing);
      expect(evaluate(ring, { type: 'speed' })).toBe(colors[scheme].pinRing);
      expect(evaluate(ring, { type: 'red_light' })).toBe('#FFFFFF');
      expect(styles.cameraCircle?.['circle-stroke-width']).toBe(2.5);
    },
  );

  it.each(['light', 'dark'] as const)(
    '%s: each pin draws a registered glyph whose color stands out on the pin (3:1)',
    (scheme) => {
      const styles = cameraLayerStyles(colors[scheme], scheme);
      for (const type of ['alpr', 'speed', 'red_light'] as const) {
        const image = evaluate(styles.cameraGlyph?.['icon-image'], { type }) as string;
        const glyph = CAMERA_GLYPH_IMAGES[image];
        expect(glyph).toBeDefined();
        expect(glyph!.scheme).toBe(scheme);
        expect(glyph!.type).toBe(type);
        expect(
          contrast(colors[scheme].pinGlyph, colors[scheme].camera[type]),
        ).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it('glows only in Night drive', () => {
    expect(cameraLayerStyles(colors.light, 'light').cameraGlow).toBeNull();
    const glow = cameraLayerStyles(colors.dark, 'dark').cameraGlow;
    expect(glow).toMatchObject({ 'circle-blur': 1, 'circle-opacity': 0.45 });
    // In the type color, like the pin.
    expect(JSON.stringify(glow?.['circle-color'])).toContain(colors.dark.camera.alpr);
    // About 1.6 times the pin's radius at each zoom stop.
    const pin = cameraLayerStyles(colors.dark, 'dark').cameraCircle?.['circle-radius'] as number[];
    const halo = glow?.['circle-radius'] as number[];
    for (const i of [4, 6, 8]) expect(halo[i]).toBeCloseTo(pin[i]! * 1.6, 5);
  });
});
