import { describe, expect, it, jest } from '@jest/globals';
import type { Fix } from '@sightroute/core';

import { createLiveMap, FOLLOW_EASE_MS, type LiveCameraStop } from '../src/nav/liveMap';
import type { MotionInput } from '../src/nav/motion';
import { trackOf } from '../src/nav/routeTrack';
import { eastRoute, fixAt } from './navFixtures';

const track = trackOf(eastRoute('east', 5000).shape)!;
const FOLLOW = { zoom: 17, pitch: 50, padding: { top: 100, right: 0, bottom: 200, left: 0 } };

function setup({ frames = true } = {}) {
  let time = 1_000_000;
  let tick: (() => void) | null = null;
  const starts = jest.fn();
  const live = createLiveMap({
    now: () => time,
    clock: (t) => {
      starts();
      tick = t;
      return () => {
        tick = null;
      };
    },
  });
  const stops: LiveCameraStop[] = [];
  const pucks: number[] = [];
  const lines: number[] = [];
  live.onPuck((p) => p.position && pucks.push(p.position.lon));
  live.onLine((s) => lines.push(s.lineFrom));
  live.onCameraStop((s) => stops.push(s));
  const input = (meters: number, extra: Partial<Fix> = {}): MotionInput => ({
    fix: fixAt(meters, 0, { timestamp: time, ...extra }),
    track,
    along: meters,
    heading: 90,
  });
  return {
    live,
    stops,
    pucks,
    lines,
    starts,
    input,
    running: () => tick !== null,
    run(ms: number) {
      for (let t = 0; t < ms; t += 1000 / 60) {
        time += 1000 / 60;
        if (frames) tick?.();
      }
    },
  };
}

describe('the live map', () => {
  it('moves the marker, the line and the camera together, on every frame', () => {
    const s = setup();
    s.live.setCamera(FOLLOW);
    s.live.setInput(s.input(100));
    s.run(FOLLOW_EASE_MS + 50);
    // First the map glides to the car by itself...
    expect(s.stops[0]).toMatchObject({ duration: FOLLOW_EASE_MS, easing: 'ease', bearing: 90 });
    // ...then it is moved with it.
    s.live.setInput(s.input(107));
    const before = s.stops.length;
    const frames = s.pucks.length;
    s.run(500);
    expect(s.pucks.length - frames).toBeGreaterThan(25);
    expect(s.stops.length - before).toBe(s.pucks.length - frames);
    const last = s.stops[s.stops.length - 1]!;
    expect(last).toMatchObject({ duration: 0, zoom: 17, pitch: 50, padding: FOLLOW.padding });
    expect(last.center[0]).toBe(s.pucks[s.pucks.length - 1]);
    expect(s.lines[s.lines.length - 1]).toBeCloseTo(last.center[0] * 111_195, 0);
  });

  it('rests while the car stands still', () => {
    const s = setup();
    s.live.setCamera(FOLLOW);
    s.live.setInput(s.input(100, { speed: 0 }));
    s.run(2000);
    expect(s.running()).toBe(false);
    // A light: the same place again and again draws next to nothing.
    const drawn = s.pucks.length;
    for (let i = 0; i < 10; i++) {
      s.live.setInput(s.input(100 + (i % 3), { speed: 0 }));
      s.run(1000);
    }
    expect(s.pucks.length - drawn).toBeLessThanOrEqual(20);
    s.live.setInput(s.input(105, { speed: 5 }));
    expect(s.running()).toBe(true);
    // No more fixes: it stops by itself.
    s.run(5000);
    expect(s.running()).toBe(false);
  });

  it('draws nothing while the map is out of sight, and is right when it comes back', () => {
    const s = setup();
    s.live.setCamera(FOLLOW);
    s.live.setInput(s.input(100));
    s.run(1000);
    s.live.setActive(false);
    expect(s.running()).toBe(false);
    const drawn = s.pucks.length;
    for (let i = 2; i < 12; i++) {
      s.run(1000);
      s.live.setInput(s.input(100 + 10 * i));
    }
    expect(s.pucks.length).toBe(drawn);
    s.live.setActive(true);
    s.run(100);
    expect(s.pucks[s.pucks.length - 1]! * 111_195).toBeGreaterThan(205);
  });

  it('leaves the map alone while the driver looks around, and glides back', () => {
    const s = setup();
    s.live.setCamera(FOLLOW);
    s.live.setInput(s.input(100));
    s.run(1000);
    s.live.setCamera(null);
    const stops = s.stops.length;
    s.live.setInput(s.input(110));
    s.run(500);
    expect(s.stops.length).toBe(stops);
    s.live.setCamera(FOLLOW);
    s.run(50);
    expect(s.stops.length).toBe(stops + 1);
    expect(s.stops[stops]).toMatchObject({ duration: FOLLOW_EASE_MS, easing: 'ease' });
  });

  it('eases the zoom, also while parked', () => {
    const s = setup();
    s.live.setCamera(FOLLOW);
    s.live.setInput(s.input(100, { speed: 0 }));
    s.run(2000);
    const stops = s.stops.length;
    s.live.setCamera({ ...FOLLOW, zoom: 18 });
    s.run(5000);
    const zooms = s.stops.slice(stops).map((c) => c.zoom);
    expect(zooms[0]).toBeLessThan(17.2);
    expect(zooms[zooms.length - 1]).toBe(18);
    expect(s.running()).toBe(false);
  });

  it('jumps instead of gliding with Reduce Motion, and still follows', () => {
    const s = setup();
    s.live.setReduceMotion(true);
    s.live.setCamera({ ...FOLLOW, northUp: true });
    s.live.setInput(s.input(100));
    s.run(300);
    expect(s.stops.every((c) => c.duration === 0 && c.bearing === 0)).toBe(true);
    expect(s.stops.length).toBeGreaterThan(10);
  });

  it('shows a new route at once, from the start of its line', () => {
    const s = setup();
    s.live.setInput(s.input(100));
    s.run(500);
    const drawn = s.lines.length;
    s.live.setInput({ ...s.input(0), track: trackOf(eastRoute('new', 900).shape)! });
    expect(s.lines.length).toBe(drawn + 1);
    expect(s.lines[drawn]).toBe(0);
  });

  it('still follows, a step per fix, when the clock gives no frames', () => {
    const s = setup({ frames: false });
    s.live.setCamera(FOLLOW);
    for (let i = 0; i < 5; i++) {
      s.live.setInput(s.input(100 + 10 * i));
      s.run(1000);
    }
    expect(s.pucks[s.pucks.length - 1]! * 111_195).toBeGreaterThan(136);
    expect(s.lines[s.lines.length - 1]).toBeGreaterThan(136);
    const last = s.stops[s.stops.length - 1]!;
    expect(last).toMatchObject({ duration: 1000, easing: 'linear', zoom: 17, bearing: 90 });
    expect(last.center[0]).toBe(s.pucks[s.pucks.length - 1]);
  });

  it('caps the frame rate on a fast display', () => {
    let time = 1_000_000;
    let tick = () => undefined as void;
    const live = createLiveMap({
      now: () => time,
      clock: (t) => {
        tick = t;
        return () => undefined;
      },
    });
    let drawn = 0;
    live.onPuck(() => drawn++);
    live.setInput({ fix: fixAt(0, 0, { timestamp: time }), track, along: 0, heading: 90 });
    drawn = 0;
    for (let i = 0; i < 120; i++) {
      time += 1000 / 120;
      tick();
    }
    expect(drawn).toBeLessThanOrEqual(61);
    expect(drawn).toBeGreaterThan(50);
  });
});
