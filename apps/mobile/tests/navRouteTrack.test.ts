import { describe, expect, it } from '@jest/globals';
import { cumulativeDistances, haversineMeters } from '@sightroute/core';

import {
  CHUNK_METERS,
  chunkAt,
  chunkFeatures,
  nearLine,
  pointAlong,
  sliceTrack,
  trackOf,
} from '../src/nav/routeTrack';
import { tripTimes } from '../src/nav/tripTimes';

/** A winding road of about 3 km. */
const shape = Array.from({ length: 61 }, (_, i) => ({
  lat: 40 + i * 0.00045,
  lon: -100 + Math.sin(i / 4) * 0.0003,
}));
const track = trackOf(shape)!;
const toPoint = ([lon, lat]: [number, number]) => ({ lat, lon });
const lengthOf = (c: [number, number][]) => cumulativeDistances(c.map(toPoint)).pop() ?? 0;

describe('the route line', () => {
  it('needs two different points', () => {
    expect(trackOf(undefined)).toBeNull();
    expect(trackOf([shape[0]!])).toBeNull();
    expect(trackOf([shape[0]!, shape[0]!])).toBeNull();
    expect(trackOf(shape)).toBe(track);
  });

  it('slices exactly, between vertices too', () => {
    const part = sliceTrack(track, 123.4, 987.6);
    expect(haversineMeters(toPoint(part[0]!), pointAlong(track, 123.4))).toBeLessThan(0.01);
    expect(lengthOf(part)).toBeCloseTo(864.2, 1);
    expect(sliceTrack(track, track.length, track.length + 50)).toEqual([]);
  });

  it('starts at the car and leaves no gap before the chunks, wherever the car is', () => {
    const chunks = chunkFeatures(track).features;
    for (let along = 0; along < track.length - 1; along += 37) {
      const near = nearLine(track, along);
      expect(haversineMeters(toPoint(near[0]!), pointAlong(track, along))).toBeLessThan(0.01);
      const from = chunkAt(along) + 1;
      const far = chunks.filter((f) => f.properties.i >= from);
      const nearEnd = along + lengthOf(near);
      if (far.length > 0) {
        expect(nearEnd).toBeGreaterThan(from * CHUNK_METERS);
        // Also if the map still hides the old chunk a moment later than it redraws the near line.
        expect(from * CHUNK_METERS).toBeGreaterThan(along);
      } else {
        expect(nearEnd).toBeCloseTo(track.length, 1);
      }
      // A few points only: this is redrawn for every frame.
      expect(near.length).toBeLessThan(25);
    }
  });

  it('covers the whole route with the chunks', () => {
    const chunks = chunkFeatures(track).features;
    expect(
      chunks.reduce((sum, f) => sum + lengthOf(f.geometry.coordinates as [number, number][]), 0),
    ).toBeCloseTo(track.length, 0);
    expect(chunkFeatures(null).features).toEqual([]);
  });
});

describe('tripTimes', () => {
  const minuteOf = (ms: number) => Math.floor(ms / 60_000);

  it('gives CarPlay a time left that lands on the phone’s arrival minute', () => {
    for (let now = 0; now < 120_000; now += 7_300) {
      for (let left = 0; left < 4000; left += 97) {
        const { arrivalMs, secondsLeft } = tripTimes(now, left);
        expect(secondsLeft % 60).toBe(0);
        // CarPlay: the clock plus the time left. The phone: `arrivalMs`.
        expect(minuteOf(now + secondsLeft * 1000)).toBe(minuteOf(arrivalMs));
        expect(Math.abs(secondsLeft - left)).toBeLessThan(60);
      }
    }
  });

  it('takes nonsense as no time left', () => {
    expect(tripTimes(1000, Number.NaN)).toEqual({ arrivalMs: 1000, secondsLeft: 0 });
    expect(tripTimes(1000, -5).secondsLeft).toBe(0);
  });
});
