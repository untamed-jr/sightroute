import { describe, expect, it } from 'vitest';
import fixture from './fixtures/valhalla-route.json';
import { cumulativeDistances } from '../src/geo';
import { encodePolyline } from '../src/polyline';
import {
  ValhallaError,
  ORIGIN_HEADING_TOLERANCE,
  buildValhallaRequest,
  isValhallaNoRouteCode,
  mapValhallaManeuverType,
  parseValhallaResponse,
} from '../src/valhalla';

const MI = 1609.344;

describe('buildValhallaRequest', () => {
  it('builds an auto route request in miles with alternates and exclusions', () => {
    const body = buildValhallaRequest({
      origin: { lat: 45.512255, lon: -122.653548 },
      destination: { lat: 45.526, lon: -122.628 },
      excludeLocations: [{ lat: 45.52, lon: -122.64 }],
      alternates: 2,
      units: 'imperial',
    });
    expect(body).toMatchObject({
      costing: 'auto',
      locations: [
        { lat: 45.512255, lon: -122.653548, type: 'break' },
        { lat: 45.526, lon: -122.628, type: 'break' },
      ],
      units: 'miles',
      language: 'en-US',
      directions_options: { units: 'miles' },
      alternates: 2,
      exclude_locations: [{ lat: 45.52, lon: -122.64 }],
    });
    expect(typeof body.id).toBe('string');
  });

  it('asks for English instructions unless a language is given, in both places', () => {
    const o = { lat: 1, lon: 2 };
    const en = buildValhallaRequest({ origin: o, destination: o });
    expect(en.language).toBe('en-US');
    expect(en.directions_options).toEqual({ units: 'miles', language: 'en-US' });
    const es = buildValhallaRequest({ origin: o, destination: o, language: 'es-US' });
    expect(es.language).toBe('es-US');
    expect(es.directions_options).toEqual({ units: 'miles', language: 'es-US' });
  });

  it('uses kilometers for metric and defaults to miles', () => {
    const o = { lat: 1, lon: 2 };
    expect(buildValhallaRequest({ origin: o, destination: o, units: 'metric' })).toMatchObject({
      directions_options: { units: 'kilometers' },
    });
    expect(buildValhallaRequest({ origin: o, destination: o })).toMatchObject({
      directions_options: { units: 'miles' },
    });
  });

  it('sends the direction of travel on the origin only, so a reroute starts the way the car faces', () => {
    const body = buildValhallaRequest({
      origin: { lat: 1, lon: 1 },
      via: [{ lat: 2, lon: 2 }],
      destination: { lat: 3, lon: 3 },
      originHeading: 271.6,
    });
    expect(body.locations).toEqual([
      { lat: 1, lon: 1, type: 'break', heading: 272, heading_tolerance: ORIGIN_HEADING_TOLERANCE },
      { lat: 2, lon: 2, type: 'via' },
      { lat: 3, lon: 3, type: 'break' },
    ]);
    expect(ORIGIN_HEADING_TOLERANCE).toBeGreaterThanOrEqual(45);
    expect(ORIGIN_HEADING_TOLERANCE).toBeLessThanOrEqual(90);
  });

  it('wraps 360 to 0 and leaves out an unknown heading', () => {
    const o = { lat: 1, lon: 2 };
    const origin = (originHeading?: number) =>
      (
        buildValhallaRequest({ origin: o, destination: o, originHeading }).locations as unknown[]
      )[0];
    expect(origin(359.7)).toMatchObject({ heading: 0 });
    expect(origin(0)).toMatchObject({ heading: 0 });
    for (const unknown of [undefined, -1, Number.NaN, Number.POSITIVE_INFINITY, 400]) {
      expect(origin(unknown)).toEqual({ lat: 1, lon: 2, type: 'break' });
    }
  });

  it('omits empty exclusions and zero alternates', () => {
    const o = { lat: 1, lon: 2 };
    const body = buildValhallaRequest({ origin: o, destination: o, excludeLocations: [] });
    expect(body).not.toHaveProperty('exclude_locations');
    expect(body).not.toHaveProperty('alternates');
  });

  it('adds via points and omits alternates on multipoint routes', () => {
    const body = buildValhallaRequest({
      origin: { lat: 1, lon: 1 },
      via: [{ lat: 2, lon: 2 }],
      destination: { lat: 3, lon: 3 },
      alternates: 2,
    });
    expect(body.locations).toEqual([
      { lat: 1, lon: 1, type: 'break' },
      { lat: 2, lon: 2, type: 'via' },
      { lat: 3, lon: 3, type: 'break' },
    ]);
    expect(body).not.toHaveProperty('alternates');
  });

  it('sends stops as break locations between origin and destination, without alternates', () => {
    const body = buildValhallaRequest({
      origin: { lat: 1, lon: 1 },
      stops: [
        { lat: 2, lon: 2 },
        { lat: 2.5, lon: 2.5 },
      ],
      destination: { lat: 3, lon: 3 },
      alternates: 2,
    });
    expect(body.locations).toEqual([
      { lat: 1, lon: 1, type: 'break' },
      { lat: 2, lon: 2, type: 'break' },
      { lat: 2.5, lon: 2.5, type: 'break' },
      { lat: 3, lon: 3, type: 'break' },
    ]);
    expect(body).not.toHaveProperty('alternates');
  });

  it('builds the same body as before when the stop list is empty', () => {
    const plain = { origin: { lat: 1, lon: 1 }, destination: { lat: 3, lon: 3 }, alternates: 2 };
    expect(buildValhallaRequest({ ...plain, stops: [] })).toEqual(buildValhallaRequest(plain));
    expect(buildValhallaRequest(plain).alternates).toBe(2);
  });

  it('asks Valhalla to avoid tolls, highways and ferries through auto costing options', () => {
    const o = { lat: 1, lon: 2 };
    expect(
      buildValhallaRequest({ origin: o, destination: o, avoid: ['tolls', 'highways', 'ferries'] })
        .costing_options,
    ).toEqual({ auto: { use_tolls: 0, use_highways: 0, use_ferry: 0 } });
    expect(
      buildValhallaRequest({ origin: o, destination: o, avoid: ['ferries'] }).costing_options,
    ).toEqual({ auto: { use_ferry: 0 } });
  });

  it('leaves costing options out when nothing is avoided', () => {
    const o = { lat: 1, lon: 2 };
    expect(buildValhallaRequest({ origin: o, destination: o })).not.toHaveProperty(
      'costing_options',
    );
    expect(buildValhallaRequest({ origin: o, destination: o, avoid: [] })).not.toHaveProperty(
      'costing_options',
    );
  });

  it('trims coordinates to 6 decimals', () => {
    const body = buildValhallaRequest({
      origin: { lat: 45.1234567891, lon: -122.9876543219 },
      destination: { lat: 0, lon: 0 },
    });
    expect((body.locations as unknown[])[0]).toMatchObject({ lat: 45.123457, lon: -122.987654 });
  });
});

describe('parseValhallaResponse', () => {
  const routes = parseValhallaResponse(fixture);

  it('parses the trip and its alternates', () => {
    expect(routes).toHaveLength(2);
    expect(new Set(routes.map((r) => r.id)).size).toBe(2);
  });

  it('converts miles to meters and keeps time in seconds', () => {
    expect(routes[0]!.distanceMeters).toBeCloseTo(fixture.trip.summary.length * MI, 6);
    expect(routes[0]!.durationSeconds).toBe(fixture.trip.summary.time);
    expect(routes[1]!.distanceMeters).toBeCloseTo(
      fixture.alternates[0]!.trip.summary.length * MI,
      6,
    );
    const m = routes[0]!.maneuvers[1]!;
    expect(m.lengthMeters).toBeCloseTo(fixture.trip.legs[0]!.maneuvers[1]!.length * MI, 6);
    expect(m.timeSeconds).toBe(fixture.trip.legs[0]!.maneuvers[1]!.time);
  });

  it('decodes the precision-6 shape consistently with the summary length', () => {
    const shape = routes[0]!.shape;
    expect(shape).toHaveLength(fixture.trip.legs[0]!.maneuvers.at(-1)!.end_shape_index + 1);
    expect(shape[0]!.lat).toBeCloseTo(45.512255, 6);
    expect(shape[0]!.lon).toBeCloseTo(-122.653548, 6);
    const total = cumulativeDistances(shape).at(-1)!;
    expect(Math.abs(total - routes[0]!.distanceMeters) / total).toBeLessThan(0.01);
  });

  it('maps maneuver fields and types', () => {
    const [depart, left, right, arrive] = routes[0]!.maneuvers;
    expect(depart).toMatchObject({ type: 'depart', beginShapeIndex: 0 });
    expect(left).toMatchObject({
      type: 'left',
      instruction: 'Turn left onto Southeast César E. Chávez Boulevard.',
      verbalPre: 'Turn left onto Southeast César E. Chávez Boulevard.',
      verbalPost: 'Continue for 1 mile.',
      streetNames: ['Southeast César E. Chávez Boulevard'],
      beginShapeIndex: 16,
      endShapeIndex: 34,
    });
    expect(right?.type).toBe('right');
    expect(arrive?.type).toBe('arrive');
    expect(arrive?.verbalPost).toBeUndefined();
  });

  it('builds a summary from the main streets', () => {
    expect(routes[0]!.summary).toBe(
      'Southeast Hawthorne Boulevard, Southeast César E. Chávez Boulevard',
    );
    expect(routes[1]!.summary).toBe('Southeast 20th Avenue, Southeast Stark Street');
  });

  it('accepts a JSON string', () => {
    expect(parseValhallaResponse(JSON.stringify(fixture))).toHaveLength(2);
  });

  it('throws TypeError on malformed input', () => {
    for (const bad of [
      null,
      42,
      '{not json',
      {},
      { trip: {} },
      { trip: { legs: 'x' } },
      { trip: { legs: [], summary: { length: 1, time: 1 } } },
      { trip: { legs: [{ shape: 5, maneuvers: [] }], summary: { length: 1, time: 1 } } },
      { trip: { legs: [{ shape: '', maneuvers: [{}] }], summary: { length: 1, time: 1 } } },
      { trip: { legs: [{ shape: '_p~iF', maneuvers: [] }], summary: { length: 1, time: 1 } } },
    ]) {
      expect(() => parseValhallaResponse(bad), JSON.stringify(bad)).toThrow(
        new TypeError('Invalid Valhalla response'),
      );
    }
  });

  it('throws ValhallaError for an error response', () => {
    const err = (() => {
      try {
        parseValhallaResponse({
          error_code: 442,
          error: 'No path could be found for input',
          status_code: 400,
          status: 'Bad Request',
        });
      } catch (e) {
        return e;
      }
      return null;
    })();
    expect(err).toBeInstanceOf(ValhallaError);
    expect((err as ValhallaError).code).toBe(442);
    expect((err as ValhallaError).noRoute).toBe(true);
  });

  it('classifies no-route error codes', () => {
    expect([170, 171, 440, 442, 449].every(isValhallaNoRouteCode)).toBe(true);
    expect([100, 154, 172, 439, 450, 500].some(isValhallaNoRouteCode)).toBe(false);
    expect(new ValhallaError(154, 'Path distance exceeds the max distance limit').noRoute).toBe(
      false,
    );
    expect(new ValhallaError(171, 'No suitable edges near location').noRoute).toBe(true);
  });

  it('uses a fallback message for an error body without text', () => {
    expect(() => parseValhallaResponse({ error_code: 171 })).toThrow('Routing error');
  });

  it('handles kilometers and concatenates multiple legs', () => {
    const leg1 = [
      { lat: 40, lon: -75 },
      { lat: 40.001, lon: -75 },
    ];
    const leg2 = [
      { lat: 40.001, lon: -75 },
      { lat: 40.001, lon: -74.999 },
      { lat: 40.002, lon: -74.999 },
    ];
    const man = (type: number, b: number, e: number, length: number) => ({
      type,
      instruction: `t${type}`,
      street_names: ['Main Street'],
      time: 10,
      length,
      begin_shape_index: b,
      end_shape_index: e,
    });
    const json = {
      trip: {
        units: 'kilometers',
        summary: { length: 0.3, time: 30 },
        legs: [
          { shape: encodePolyline(leg1), maneuvers: [man(1, 0, 1, 0.1), man(4, 1, 1, 0)] },
          {
            shape: encodePolyline(leg2),
            maneuvers: [man(1, 0, 1, 0.1), man(10, 1, 2, 0.1), man(4, 2, 2, 0)],
          },
        ],
      },
    };
    const [route] = parseValhallaResponse(json);
    expect(route!.distanceMeters).toBeCloseTo(300, 9);
    expect(route!.shape).toHaveLength(4);
    expect(route!.maneuvers.map((m) => [m.type, m.beginShapeIndex, m.endShapeIndex])).toEqual([
      ['depart', 0, 1],
      ['arrive', 1, 1],
      ['depart', 1, 2],
      ['right', 2, 3],
      ['arrive', 3, 3],
    ]);
    expect(route!.maneuvers[0]!.lengthMeters).toBeCloseTo(100, 9);
    // One leg per stop: where each ends on the shape, and its own distance and time.
    expect(route!.legs).toHaveLength(2);
    expect(route!.legs![0]).toMatchObject({ endShapeIndex: 1, durationSeconds: 20 });
    expect(route!.legs![0]!.distanceMeters).toBeCloseTo(100, 9);
    expect(route!.legs![1]).toMatchObject({ endShapeIndex: 3, durationSeconds: 30 });
    expect(route!.legs![1]!.distanceMeters).toBeCloseTo(200, 9);
  });

  it('reads leg distance and time from the leg summary when there is one', () => {
    const shape = encodePolyline([
      { lat: 40, lon: -75 },
      { lat: 40.001, lon: -75 },
    ]);
    const leg = (time: number) => ({
      shape,
      summary: { length: 0.5, time },
      maneuvers: [
        {
          type: 1,
          instruction: '',
          time: 1,
          length: 0.1,
          begin_shape_index: 0,
          end_shape_index: 1,
        },
        { type: 4, instruction: '', time: 0, length: 0, begin_shape_index: 1, end_shape_index: 1 },
      ],
    });
    const [route] = parseValhallaResponse({
      trip: { units: 'kilometers', summary: { length: 1, time: 90 }, legs: [leg(40), leg(50)] },
    });
    expect(route!.legs!.map((l) => [l.endShapeIndex, l.distanceMeters, l.durationSeconds])).toEqual(
      [
        [1, 500, 40],
        [2, 500, 50],
      ],
    );
  });

  it('leaves legs out of a route with a single leg', () => {
    const [route] = parseValhallaResponse(fixture);
    expect(route).not.toHaveProperty('legs');
  });

  it('parses a cross-country route whose shape has hundreds of thousands of points', () => {
    // Valhalla returns roughly one point per 10 m of road at precision 6, so a multi-day drive
    // has a shape far larger than an engine's argument limit.
    const count = 400_000;
    const points = Array.from({ length: count }, (_, i) => ({ lat: 30 + i * 1e-5, lon: -100 }));
    const json = {
      trip: {
        units: 'kilometers',
        summary: { length: 444, time: 16_000 },
        legs: [
          {
            shape: encodePolyline(points),
            maneuvers: [
              {
                type: 1,
                begin_shape_index: 0,
                end_shape_index: count - 1,
                length: 444,
                time: 16_000,
              },
              {
                type: 4,
                begin_shape_index: count - 1,
                end_shape_index: count - 1,
                length: 0,
                time: 0,
              },
            ],
          },
        ],
      },
    };
    const [route] = parseValhallaResponse(json);
    expect(route!.shape).toHaveLength(count);
    expect(route!.shape[count - 1]!.lat).toBeCloseTo(30 + (count - 1) * 1e-5, 5);
  });
});

describe('mapValhallaManeuverType', () => {
  it('maps the documented integer types', () => {
    expect(mapValhallaManeuverType(10)).toBe('right');
    expect(mapValhallaManeuverType(15)).toBe('left');
    expect(mapValhallaManeuverType(4)).toBe('arrive');
    const expected: Array<[number, string]> = [
      [0, 'other'],
      [1, 'depart'],
      [2, 'depart'],
      [3, 'depart'],
      [5, 'arrive'],
      [6, 'arrive'],
      [7, 'straight'],
      [8, 'straight'],
      [9, 'slight_right'],
      [11, 'sharp_right'],
      [12, 'uturn'],
      [13, 'uturn'],
      [14, 'sharp_left'],
      [16, 'slight_left'],
      [17, 'ramp'],
      [18, 'ramp'],
      [19, 'ramp'],
      [20, 'exit'],
      [21, 'exit'],
      [22, 'fork'],
      [23, 'fork'],
      [24, 'fork'],
      [25, 'merge'],
      [26, 'roundabout'],
      [27, 'roundabout'],
      [28, 'other'],
      [31, 'other'],
      [37, 'merge'],
      [38, 'merge'],
      [43, 'other'],
      [99, 'other'],
      [-1, 'other'],
    ];
    for (const [code, type] of expected)
      expect(mapValhallaManeuverType(code), String(code)).toBe(type);
  });
});
