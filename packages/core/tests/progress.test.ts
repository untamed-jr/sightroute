import { describe, expect, it } from 'vitest';
import { cumulativeDistances, destinationPoint } from '../src/geo';
import { createOffRouteDetector, legProgress, snapToRoute } from '../src/progress';
import type { LatLng, Maneuver, Route, RouteProgress } from '../src/index';

const start = { lat: 39.7392, lon: -104.9903 };
const shape: LatLng[] = Array.from({ length: 21 }, (_, i) => destinationPoint(start, 0, i * 100));
const total = cumulativeDistances(shape).at(-1)!;

function man(type: Maneuver['type'], b: number, e: number, timeSeconds: number): Maneuver {
  return {
    type,
    instruction: type,
    streetNames: [],
    beginShapeIndex: b,
    endShapeIndex: e,
    lengthMeters: (e - b) * 100,
    timeSeconds,
  };
}

const route: Route = {
  id: 'r',
  shape,
  distanceMeters: total,
  durationSeconds: 200,
  maneuvers: [man('depart', 0, 10, 100), man('straight', 10, 20, 100), man('arrive', 20, 20, 0)],
  summary: '',
};

function at(along: number, eastOffset = 0): LatLng {
  return destinationPoint(destinationPoint(start, 0, along), 90, eastOffset);
}

describe('snapToRoute', () => {
  it('gives the correct remaining distance mid-route, within 1%', () => {
    const p = snapToRoute(route, at(750, 10));
    expect(p.shapeIndex).toBe(7);
    expect(p.offsetMeters).toBeCloseTo(10, 1);
    expect(p.distanceAlongMeters).toBeCloseTo(750, 0);
    expect(Math.abs(p.remainingMeters - 1250) / 1250).toBeLessThan(0.01);
    expect(p.snapped.lat).toBeCloseTo(at(750).lat, 6);
  });

  it('reports the upcoming maneuver and the distance to it', () => {
    const p = snapToRoute(route, at(750));
    expect(p.maneuverIndex).toBe(1);
    expect(p.distanceToManeuverMeters).toBeCloseTo(250, 0);
    const late = snapToRoute(route, at(1500));
    expect(late.maneuverIndex).toBe(2);
    expect(late.distanceToManeuverMeters).toBeCloseTo(500, 0);
  });

  it('derives remaining time from maneuver times', () => {
    expect(snapToRoute(route, at(750)).remainingSeconds).toBeCloseTo(125, 0);
    expect(snapToRoute(route, at(0)).remainingSeconds).toBeCloseTo(200, 6);
    expect(snapToRoute(route, at(1500)).remainingSeconds).toBeCloseTo(50, 0);
  });

  it('clamps before the start and after the end', () => {
    const before = snapToRoute(route, at(-100));
    expect(before.distanceAlongMeters).toBe(0);
    expect(before.offsetMeters).toBeCloseTo(100, 0);
    expect(before.maneuverIndex).toBe(1);
    const after = snapToRoute(route, at(2100));
    expect(after.remainingMeters).toBeCloseTo(0, 6);
    expect(after.remainingSeconds).toBeCloseTo(0, 6);
    expect(after.maneuverIndex).toBe(2);
    expect(after.distanceToManeuverMeters).toBeCloseTo(0, 6);
  });

  it('scales remaining distance to the route total when the shape length differs', () => {
    const p = snapToRoute({ ...route, distanceMeters: total * 1.1 }, at(1000));
    expect(p.remainingMeters).toBeCloseTo(total * 1.1 * 0.5, 0);
  });

  it('uses the hint to pick the right pass on an out-and-back route', () => {
    const back = [...shape, ...shape.slice(0, -1).reverse()];
    const r: Route = { ...route, shape: back, distanceMeters: 4000, maneuvers: [] };
    const p = at(500, 2);
    expect(snapToRoute(r, p).shapeIndex).toBe(5);
    const later = snapToRoute(r, p, 30);
    expect(later.shapeIndex).toBe(34);
    expect(later.distanceAlongMeters).toBeCloseTo(3500, 0);
  });

  it('falls back to a full search when the hint is far off', () => {
    const p = snapToRoute(route, at(300, 5), 18);
    expect(p.shapeIndex).toBe(3);
    expect(p.offsetMeters).toBeCloseTo(5, 0);
  });

  it('handles a route with no maneuvers', () => {
    const p = snapToRoute({ ...route, maneuvers: [] }, at(500));
    expect(p.maneuverIndex).toBe(-1);
    expect(p.remainingSeconds).toBeCloseTo(150, 0);
    expect(p.distanceToManeuverMeters).toBeCloseTo(1500, 0);
  });

  it('handles single-point routes and rejects empty ones', () => {
    const p = snapToRoute({ ...route, shape: [start], maneuvers: [] }, at(50));
    expect(p.shapeIndex).toBe(0);
    expect(p.offsetMeters).toBeCloseTo(50, 0);
    expect(p.remainingMeters).toBe(0);
    expect(() => snapToRoute({ ...route, shape: [] }, start)).toThrow(TypeError);
  });
});

describe('snapToRoute continuity', () => {
  const origin = { lat: 39.7392, lon: -104.9903 };
  const pt = (north: number, east = 0): LatLng =>
    destinationPoint(destinationPoint(origin, 0, north), 90, east);
  const mk = (pts: LatLng[]): Route => ({
    id: 'c',
    shape: pts,
    distanceMeters: cumulativeDistances(pts).at(-1)!,
    durationSeconds: 300,
    maneuvers: [],
    summary: '',
  });

  // A divided road: 1.5 km north, a U-turn, then back on the other carriageway 10 m to the west.
  const divided: LatLng[] = [];
  for (let n = 0; n <= 1500; n += 50) divided.push(pt(n, 0));
  for (let n = 1500; n >= 0; n -= 50) divided.push(pt(n, -10));

  it('does not jump ahead to the return carriageway when a fix drifts toward it', () => {
    const r = mk(divided);
    let hint = 0; // a new route starts at its first segment
    // All the way to the U-turn: the return side is inside the search window for the last 150 m.
    for (let n = 0; n <= 1490; n += 10) {
      // Every third fix drifts 6 m west: nearer the return carriageway than the one we're on.
      const p = snapToRoute(r, pt(n, n % 60 === 0 ? -6 : 0), hint);
      hint = p.shapeIndex;
      expect(Math.abs(p.distanceAlongMeters - n)).toBeLessThan(1);
    }
  });

  it('does not jump back before the U-turn when a fix drifts toward the outbound side', () => {
    const r = mk(divided);
    let hint: number | undefined;
    let prev = -1;
    // Out, around the U-turn and 600 m back.
    const fixes: LatLng[] = [];
    for (let n = 1300; n <= 1500; n += 20) fixes.push(pt(n, 0));
    for (let n = 1500; n >= 900; n -= 20) fixes.push(pt(n, n % 60 === 0 ? -4 : -10));
    hint = snapToRoute(r, fixes[0]!).shapeIndex;
    for (const f of fixes) {
      const p = snapToRoute(r, f, hint);
      hint = p.shapeIndex;
      expect(p.distanceAlongMeters).toBeGreaterThanOrEqual(prev - 1);
      prev = p.distanceAlongMeters;
    }
    expect(prev).toBeCloseTo(1500 + 10 + 600, -1);
  });

  it('stays on the first pass where the route crosses itself (loop ramp)', () => {
    // North through a crossing at 300 m, then a 270° loop that comes back west through it.
    const loop: LatLng[] = [];
    for (let n = 0; n <= 450; n += 50) loop.push(pt(n, 0));
    for (let e = 50; e <= 150; e += 50) loop.push(pt(450, e));
    for (let n = 400; n >= 300; n -= 50) loop.push(pt(n, 150));
    for (let e = 100; e >= -300; e -= 50) loop.push(pt(300, e));
    const r = mk(loop);
    const offRoute = createOffRouteDetector();
    let hint: number | undefined;
    for (let n = 200; n <= 450; n += 10) {
      const p = snapToRoute(r, pt(n, -3), hint);
      hint = p.shapeIndex;
      expect(Math.abs(p.distanceAlongMeters - n)).toBeLessThan(1);
      expect(offRoute(p, 5)).toBe(false);
    }
    // Second pass, westbound through the same crossing, a few meters north of the line.
    let prev = 450;
    for (let e = 150; e >= -200; e -= 10) {
      const p = snapToRoute(r, pt(303, e), hint);
      hint = p.shapeIndex;
      expect(p.distanceAlongMeters).toBeGreaterThanOrEqual(prev - 1);
      expect(offRoute(p, 5)).toBe(false);
      prev = p.distanceAlongMeters;
    }
    expect(prev).toBeCloseTo(450 + 150 + 150 + 350, -1);
  });

  it('moves to the return pass shortly after turning around on an undivided road', () => {
    // Out and back along the very same line, 100 m segments, turning around at 2000 m.
    const r = mk([...shape, ...shape.slice(0, -1).reverse()]);
    let hint = 0;
    for (let n = 0; n <= 1990; n += 15) hint = snapToRoute(r, at(n, 2), hint).shapeIndex;
    let prev = 0;
    for (let n = 1980; n >= 1000; n -= 15) {
      const p = snapToRoute(r, at(n, n % 2 === 0 ? 2 : -2), hint);
      hint = p.shapeIndex;
      // Which pass is ambiguous right at the turn; it has to settle within 150 m and stay put.
      if (n <= 1850) {
        expect(p.distanceAlongMeters).toBeCloseTo(2000 + (2000 - n), 0);
        expect(p.distanceAlongMeters).toBeGreaterThan(prev);
      }
      prev = p.distanceAlongMeters;
    }
  });

  it('still catches up after a gap in fixes (tunnel)', () => {
    const r = mk(divided);
    const hint = snapToRoute(r, pt(100, 0)).shapeIndex;
    const p = snapToRoute(r, pt(900, 0), hint);
    expect(p.distanceAlongMeters).toBeCloseTo(900, 0);
  });
});

describe('createOffRouteDetector', () => {
  const progress = (offsetMeters: number): RouteProgress => ({
    ...snapToRoute(route, at(500)),
    offsetMeters,
  });

  it('requires 2 consecutive off-route fixes', () => {
    const isOff = createOffRouteDetector();
    expect(isOff(progress(80), 10)).toBe(false);
    expect(isOff(progress(80), 10)).toBe(true);
    expect(isOff(progress(80), 10)).toBe(true);
  });

  it('resets on any on-route fix', () => {
    const isOff = createOffRouteDetector();
    expect(isOff(progress(80), 5)).toBe(false);
    expect(isOff(progress(10), 5)).toBe(false);
    expect(isOff(progress(80), 5)).toBe(false);
    expect(isOff(progress(80), 5)).toBe(true);
  });

  it('adds GPS accuracy to the threshold', () => {
    const isOff = createOffRouteDetector();
    expect(isOff(progress(60), 30)).toBe(false);
    expect(isOff(progress(60), 30)).toBe(false);
    expect(isOff(progress(60), 10)).toBe(false);
    expect(isOff(progress(60), 10)).toBe(true);
  });

  it('treats an invalid accuracy as zero and honors custom options', () => {
    const isOff = createOffRouteDetector({ thresholdMeters: 20, consecutive: 3 });
    expect(isOff(progress(25), Number.NaN)).toBe(false);
    expect(isOff(progress(25), -5)).toBe(false);
    expect(isOff(progress(25), 0)).toBe(true);
  });
});

describe('legProgress', () => {
  const legged: Route = {
    ...route,
    maneuvers: [
      man('depart', 0, 10, 100),
      man('arrive', 10, 10, 0),
      man('depart', 10, 20, 100),
      man('arrive', 20, 20, 0),
    ],
    legs: [
      { endShapeIndex: 10, distanceMeters: 1000, durationSeconds: 100 },
      { endShapeIndex: 20, distanceMeters: 1000, durationSeconds: 100 },
    ],
  };

  it('finds the leg being driven and the distance to its end', () => {
    const p = snapToRoute(legged, at(750));
    expect(legProgress(legged, p, 0)).toEqual({
      legIndex: 0,
      metersToLegEnd: expect.closeTo(250, 0) as number,
    });
  });

  it('measures to the end of the leg asked for', () => {
    const p = snapToRoute(legged, at(1200));
    const leg = legProgress(legged, p, 1);
    expect(leg?.legIndex).toBe(1);
    expect(leg?.metersToLegEnd).toBeCloseTo(800, 0);
  });

  it('goes negative past the end of the leg', () => {
    const p = snapToRoute(legged, at(1100));
    expect(legProgress(legged, p, 0)?.metersToLegEnd).toBeCloseTo(-100, 0);
  });

  it('is null for a route without legs or a leg it does not have', () => {
    const p = snapToRoute(route, at(750));
    expect(legProgress(route, p, 0)).toBeNull();
    expect(legProgress(legged, p, 2)).toBeNull();
  });
});
