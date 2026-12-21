import { describe, expect, it } from '@jest/globals';
import { destinationPoint, type Fix, type LatLng } from '@sightroute/core';
import { openPack } from '@sightroute/speed-limits';

import { PackBuilder, type RoadInput } from '../../../tools/speed-limits/src/encode';
import { LIMIT_UNKNOWN, roadClassCode } from '../../../tools/speed-limits/src/format';
import { packLimitAt } from '../src/speedLimits/packLookup';

function road(coords: [number, number][], over: Partial<RoadInput> = {}): RoadInput {
  return {
    coords,
    classCode: roadClassCode('primary'),
    forward: 45,
    backward: 45,
    oneway: false,
    unitAssumed: false,
    ...over,
  };
}

function pack(roads: RoadInput[]) {
  const b = new PackBuilder();
  for (const r of roads) b.add(r);
  return openPack(b.build().bytes);
}

function fix(p: LatLng, heading?: number, speed = 15): Fix {
  return { lat: p.lat, lon: p.lon, accuracy: 5, heading, speed, timestamp: 0 };
}

// An east-west primary road with a 45 mph limit along latitude 39.71.
const MAIN = road([
  [-75.62, 39.71],
  [-75.6, 39.71],
]);

describe('packLimitAt', () => {
  it('finds the limit of the road being driven', () => {
    const hit = packLimitAt([pack([MAIN])], fix({ lat: 39.71005, lon: -75.61 }, 90));
    expect(hit).toMatchObject({ value: 45, unit: 'mph', unitAssumed: false, roadClass: 'primary' });
    expect(hit!.distanceM).toBeLessThan(10);
  });

  it('does not take a parallel road 25 m away for the untagged street being driven', () => {
    const beside = destinationPoint({ lat: 39.71, lon: -75.61 }, 0, 25);
    expect(packLimitAt([pack([MAIN])], fix(beside, 90))).toBeNull();
  });

  it('does not take a tagged cross street for the untagged street being driven', () => {
    // Heading north on an untagged street, 6 m past the junction with the packed road.
    const past = destinationPoint({ lat: 39.71, lon: -75.61 }, 0, 6);
    expect(packLimitAt([pack([MAIN])], fix(past, 0))).toBeNull();
    // Heading east on the packed road itself, same spot: found.
    expect(packLimitAt([pack([MAIN])], fix(past, 90))?.value).toBe(45);
  });

  it('uses no heading when stopped, and then only a road right there', () => {
    const p = pack([MAIN]);
    expect(packLimitAt([p], fix({ lat: 39.71003, lon: -75.61 }, 0, 0))?.value).toBe(45);
    const offset = destinationPoint({ lat: 39.71, lon: -75.61 }, 0, 15);
    expect(packLimitAt([p], fix(offset, undefined, 0))).toBeNull();
  });

  it('reports no limit for a direction the pack has none for', () => {
    const p = pack([
      road(MAIN.coords as [number, number][], { forward: 45, backward: LIMIT_UNKNOWN }),
    ]);
    expect(packLimitAt([p], fix({ lat: 39.71, lon: -75.61 }, 90))?.value).toBe(45);
    expect(packLimitAt([p], fix({ lat: 39.71, lon: -75.61 }, 270))).toBeNull();
  });

  it('passes on the unit-assumed flag, with the number already in mph', () => {
    const p = pack([
      road(MAIN.coords as [number, number][], { forward: 30, backward: 30, unitAssumed: true }),
    ]);
    expect(packLimitAt([p], fix({ lat: 39.71, lon: -75.61 }, 90))).toMatchObject({
      value: 30,
      unitAssumed: true,
    });
  });

  it('looks in every pack given and takes the nearest match (state packs overlap)', () => {
    const near = pack([MAIN]);
    const other = pack([
      road(
        [
          [-75.62, 39.71012],
          [-75.6, 39.71012],
        ],
        { forward: 55, backward: 55 },
      ),
    ]);
    expect(packLimitAt([other, near], fix({ lat: 39.71001, lon: -75.61 }, 90))?.value).toBe(45);
    expect(packLimitAt([], fix({ lat: 39.71, lon: -75.61 }, 90))).toBeNull();
  });
});

describe('lookup cost', () => {
  /**
   * A dense tile: a 150 x 150 grid of streets, each a 60-point wiggly polyline, all in one
   * 0.05 degree tile (more road than the busiest real city tiles). Node timing is not Hermes
   * timing: this guards against regressions; the device budget (about 5 ms a fix) is checked on a
   * phone.
   */
  function densePack() {
    const roads: RoadInput[] = [];
    const west = -75.65;
    const south = 39.7;
    const n = 150;
    const step = 0.048 / n;
    for (let i = 0; i < n; i++) {
      const lat = south + 0.001 + i * step;
      const lon = west + 0.001 + i * step;
      const ew: [number, number][] = [];
      const ns: [number, number][] = [];
      for (let j = 0; j < 60; j++) {
        const t = 0.001 + j * 0.0008;
        const wiggle = (j % 3) * 0.00007;
        ew.push([west + t, lat + wiggle]);
        ns.push([lon + wiggle, south + t]);
      }
      roads.push(road(ew, { forward: 25 + (i % 4) * 5 }), road(ns, { forward: 30 }));
    }
    const b = new PackBuilder();
    for (const r of roads) b.add(r);
    return b.build().bytes;
  }

  it('decodes a dense tile once and then answers each fix well under 5 ms', () => {
    const bytes = densePack();
    const p = openPack(bytes);
    const at = fix({ lat: 39.72, lon: -75.63 }, 90);

    const coldStart = performance.now();
    packLimitAt([p], at);
    const cold = performance.now() - coldStart;

    const runs = 200;
    const warmStart = performance.now();
    for (let i = 0; i < runs; i++) {
      packLimitAt([p], fix({ lat: 39.72 + i * 1e-5, lon: -75.63 }, 90));
    }
    const warm = (performance.now() - warmStart) / runs;

    // The fixture really is one dense tile.
    expect(p.header.tileCount).toBe(1);
    expect(bytes.length).toBeGreaterThan(50_000);
    expect(cold).toBeLessThan(50);
    expect(warm).toBeLessThan(5);
    // Kept in the test output for the device comparison.
    console.warn(
      `pack lookup: cold ${cold.toFixed(2)} ms (decode), warm ${warm.toFixed(3)} ms/fix, ${bytes.length} B`,
    );
  });
});
