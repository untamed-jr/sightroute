import { describe, expect, it } from '@jest/globals';

import {
  createZoomFollower,
  FOLLOW_ZOOM_HIGHWAY,
  FOLLOW_ZOOM_TOWN,
  FOLLOW_ZOOM_TURN,
  followZoom,
  HIGHWAY_SPEED_MPS,
  MAX_ZOOM_RATE_PER_SECOND,
  speedZoom,
  stepZoom,
  TOWN_SPEED_MPS,
  TURN_ZOOM_DISTANCE_METERS,
} from '../src/nav/followCamera';

describe('speedZoom', () => {
  it('is close in town and wide on the highway', () => {
    expect(speedZoom(0)).toBe(FOLLOW_ZOOM_TOWN);
    expect(speedZoom(TOWN_SPEED_MPS)).toBe(FOLLOW_ZOOM_TOWN);
    expect(speedZoom(HIGHWAY_SPEED_MPS)).toBe(FOLLOW_ZOOM_HIGHWAY);
    expect(speedZoom(45)).toBe(FOLLOW_ZOOM_HIGHWAY);
  });

  it('changes continuously in between, never jumping at one speed', () => {
    let previous = speedZoom(TOWN_SPEED_MPS);
    for (let v = TOWN_SPEED_MPS; v <= HIGHWAY_SPEED_MPS; v += 0.5) {
      const z = speedZoom(v);
      expect(z).toBeLessThanOrEqual(previous);
      expect(previous - z).toBeLessThan(0.2);
      previous = z;
    }
  });

  it('treats an unknown speed as town speed', () => {
    expect(speedZoom(undefined)).toBe(FOLLOW_ZOOM_TOWN);
    expect(speedZoom(-1)).toBe(FOLLOW_ZOOM_TOWN);
    expect(speedZoom(Number.NaN)).toBe(FOLLOW_ZOOM_TOWN);
  });
});

describe('followZoom', () => {
  const highway = { speedMps: HIGHWAY_SPEED_MPS, maneuverType: 'exit' as const };

  it('zooms in as a turn comes up, from about 300 m', () => {
    expect(followZoom({ ...highway, distanceToManeuverMeters: 1000 })).toBe(FOLLOW_ZOOM_HIGHWAY);
    expect(followZoom({ ...highway, distanceToManeuverMeters: TURN_ZOOM_DISTANCE_METERS })).toBe(
      FOLLOW_ZOOM_HIGHWAY,
    );
    const half = followZoom({ ...highway, distanceToManeuverMeters: 150 });
    expect(half).toBeGreaterThan(FOLLOW_ZOOM_HIGHWAY);
    expect(half).toBeLessThan(FOLLOW_ZOOM_TURN);
    expect(followZoom({ ...highway, distanceToManeuverMeters: 0 })).toBe(FOLLOW_ZOOM_TURN);
  });

  it('gets closer the nearer the turn', () => {
    const at = (d: number) => followZoom({ ...highway, distanceToManeuverMeters: d });
    expect(at(50)).toBeGreaterThan(at(150));
    expect(at(150)).toBeGreaterThan(at(250));
  });

  it('does not zoom in for carrying straight on', () => {
    for (const maneuverType of ['straight', 'depart', 'other'] as const) {
      expect(followZoom({ speedMps: 30, maneuverType, distanceToManeuverMeters: 20 })).toBe(
        FOLLOW_ZOOM_HIGHWAY,
      );
    }
    expect(followZoom({ speedMps: 30, distanceToManeuverMeters: 20 })).toBe(FOLLOW_ZOOM_HIGHWAY);
  });

  it('is back to the speed zoom once the turn is behind (the next maneuver is far)', () => {
    expect(followZoom({ speedMps: 5, maneuverType: 'right', distanceToManeuverMeters: 900 })).toBe(
      FOLLOW_ZOOM_TOWN,
    );
  });

  it('with Reduce Motion: no turn zoom, and whole steps only', () => {
    const z = followZoom({
      speedMps: 18,
      maneuverType: 'left',
      distanceToManeuverMeters: 10,
      reduceMotion: true,
    });
    expect(Number.isInteger(z)).toBe(true);
    expect(z).toBeLessThanOrEqual(FOLLOW_ZOOM_TOWN);
    expect(z).toBeGreaterThanOrEqual(FOLLOW_ZOOM_HIGHWAY);
  });
});

describe('stepZoom', () => {
  it('goes straight to the target the first time and with Reduce Motion', () => {
    expect(stepZoom(undefined, 16.3, 0)).toBe(16.3);
    expect(stepZoom(15, 17, 1000, true)).toBe(17);
  });

  it('moves at most the max rate per second toward the target', () => {
    expect(stepZoom(15, 17, 1000)).toBeCloseTo(15 + MAX_ZOOM_RATE_PER_SECOND, 5);
    expect(stepZoom(17, 15, 1000)).toBeCloseTo(17 - MAX_ZOOM_RATE_PER_SECOND, 5);
    expect(stepZoom(16, 16.2, 1000)).toBeCloseTo(16.2, 5);
  });

  it('does not move much after a long gap in fixes', () => {
    expect(stepZoom(15, 17, 60_000)).toBeCloseTo(15 + 2 * MAX_ZOOM_RATE_PER_SECOND, 5);
  });
});

describe('createZoomFollower', () => {
  it('eases toward a new target over successive fixes and settles there', () => {
    const follower = createZoomFollower();
    expect(follower.next({ speedMps: 35 }, 0)).toBe(FOLLOW_ZOOM_HIGHWAY);
    let zoom = FOLLOW_ZOOM_HIGHWAY;
    for (let t = 1; t <= 10; t++) {
      const next = follower.next({ speedMps: 3 }, t * 1000);
      expect(next).toBeGreaterThanOrEqual(zoom);
      zoom = next;
    }
    expect(zoom).toBe(FOLLOW_ZOOM_TOWN);
  });

  it('with Reduce Motion, holds its step while the speed jitters around a boundary', () => {
    // Find a speed where the speed zoom sits halfway between two whole steps.
    let boundary = TOWN_SPEED_MPS;
    while (speedZoom(boundary) % 1 > 0.5 || speedZoom(boundary) % 1 === 0) boundary += 0.05;
    const follower = createZoomFollower();
    const zooms = new Set<number>();
    for (let t = 0; t < 30; t++) {
      const jitter = t % 2 === 0 ? -0.6 : 0.6;
      zooms.add(follower.next({ speedMps: boundary + jitter, reduceMotion: true }, t * 1000));
    }
    expect(zooms.size).toBe(1);
    // A clear change of speed still changes the step.
    expect(follower.next({ speedMps: 40, reduceMotion: true }, 31_000)).toBe(FOLLOW_ZOOM_HIGHWAY);
  });
});
