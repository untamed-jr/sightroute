/**
 * Service roads through the relay: the app's `road_classes` flag asks Geoapify for
 * `route_details`, and the steps whose `road_class` is `service_other` (alleys, driveways, parking
 * aisles) come back as shape-index spans core reads into `Route.serviceRoads`. The fixture is
 * hand-built from the documented RouteStep fields, not recorded (see speedLimits.test.ts).
 */

import { describe, expect, it } from 'vitest';
import { parseValhallaResponse } from '../../../packages/core/src/index';
import { geoapifyRouteToValhalla, geoapifyRouteUrl } from '../src/geoapify';
import { sanitizeRouteBody } from '../src/sanitize';
import detailsFixture from './fixtures/geoapify-route-details.json';
import routeFixture from './fixtures/geoapify-route.json';

const CONFIG = { UPSTREAM_BASE: 'https://api.geoapify.com', UPSTREAM_API_KEY: 'key' };
const BODY = {
  locations: [
    { lat: 37.785, lon: -122.40571, type: 'break' },
    { lat: 37.7896, lon: -122.40418, type: 'break' },
  ],
  costing: 'auto',
};
const urlFor = (extra: object): string =>
  geoapifyRouteUrl(CONFIG as never, sanitizeRouteBody(JSON.stringify({ ...BODY, ...extra }))).url
    .href;

function translate(result: unknown) {
  const out = geoapifyRouteToValhalla(JSON.stringify(result));
  if (out.kind !== 'ok') throw new Error(out.kind);
  const json = JSON.parse(out.body) as { trip: { legs: { service_roads?: unknown }[] } };
  return { leg: json.trip.legs[0]!, route: parseValhallaResponse(json)[0]! };
}

/** The details fixture with these road classes on its steps. */
function withClasses(classes: unknown[]) {
  const result = detailsFixture.results[0]!;
  const leg = result.legs[0]!;
  const steps = leg.steps.map((s, i) => ({ ...s, road_class: classes[i] }));
  return { results: [{ ...result, legs: [{ ...leg, steps }] }] };
}

describe('road classes', () => {
  it('adds route_details once, whichever flag asks, and only for a literal true', () => {
    expect(urlFor({ road_classes: true })).toBe(urlFor({ speed_limits: true }));
    expect(urlFor({ road_classes: true, speed_limits: true })).toBe(urlFor({ speed_limits: true }));
    expect(urlFor({ road_classes: 1 })).toBe(urlFor({}));
    expect(urlFor({})).not.toContain('route_details');
  });

  it('returns service stretches as merged spans', () => {
    const { leg, route } = translate(
      withClasses(['service_other', 'service_other', 'residential', 'service_other', 'primary']),
    );
    expect(leg.service_roads).toEqual([
      [0, 2],
      [3, 4],
    ]);
    expect(route.serviceRoads).toEqual([
      { beginShapeIndex: 0, endShapeIndex: 2 },
      { beginShapeIndex: 3, endShapeIndex: 4 },
    ]);
  });

  it('says "none" with an empty list and "unknown" with no field', () => {
    expect(translate(detailsFixture).leg.service_roads).toEqual([]);
    expect(translate(withClasses([])).leg).not.toHaveProperty('service_roads');
    expect(translate(routeFixture).leg).not.toHaveProperty('service_roads');
    expect(translate(routeFixture).route).not.toHaveProperty('serviceRoads');
  });
});
