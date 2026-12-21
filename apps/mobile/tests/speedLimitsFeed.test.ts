import { describe, expect, it, jest } from '@jest/globals';
import { destinationPoint, type Fix, type LatLng } from '@sightroute/core';

import type { SpeedLimitAnswer, TracePoint } from '../src/api/relay';
import { createLiveSpeedLimit, MIN_REQUEST_INTERVAL_MS } from '../src/nav/liveSpeedLimit';
import type { PackHit } from '../src/speedLimits/packLookup';
import {
  createSpeedLimitFeed,
  LIVE_HANDOFF_MS,
  PACK_HOLD_MS,
} from '../src/speedLimits/speedLimitFeed';

type Request = (trace: TracePoint[], signal: AbortSignal) => Promise<SpeedLimitAnswer>;

const HIT: PackHit = {
  value: 45,
  unit: 'mph',
  unitAssumed: false,
  roadClass: 'primary',
  distanceM: 3,
};

/** The live answer: a residential limit whose stretch ends at the trace (it is re-asked often). */
const behind = (trace: TracePoint[]): SpeedLimitAnswer => ({
  limit: { value: 25, unit: 'mph' },
  roadClass: 'residential',
  shape: trace.map(({ lat, lon }) => ({ lat, lon })),
});

function setup(lookup: (fix: Fix, second: number) => PackHit | null) {
  let now = 0;
  let at: LatLng = { lat: 38.5, lon: -121.5 };
  const request = jest.fn<Request>(async (trace) => behind(trace));
  const live = createLiveSpeedLimit({ request, now: () => now });
  let second = 0;
  const feed = createSpeedLimitFeed({
    lookup: (fix) => lookup(fix, second),
    live,
    now: () => now,
  });
  const sources: Array<string | null> = [];
  async function drive(seconds: number, wanted = true) {
    for (let i = 0; i < seconds; i++) {
      now += 1000;
      second++;
      at = destinationPoint(at, 0, 15);
      feed.update({ ...at, accuracy: 5, heading: 0, speed: 15, timestamp: now }, wanted);
      await Promise.resolve();
      await Promise.resolve();
      sources.push(feed.limit()?.source ?? null);
    }
  }
  return { feed, request, drive, sources };
}

describe('speed limit feed', () => {
  it('shows the pack limit once two lookups agree, and the live lookup never asks', async () => {
    const s = setup(() => HIT);
    await s.drive(1);
    expect(s.feed.limit()).toBeNull();
    await s.drive(1);
    expect(s.feed.limit()).toEqual({ value: 45, unit: 'mph', source: 'pack' });
    await s.drive(300);
    expect(s.request).not.toHaveBeenCalled();
    expect(s.sources.slice(1).every((src) => src === 'pack')).toBe(true);
  });

  it('asks the live lookup when no pack covers the road, after a short handoff', async () => {
    const s = setup(() => null);
    await s.drive(LIVE_HANDOFF_MS / 1000 - 1);
    expect(s.request).not.toHaveBeenCalled();
    await s.drive(5);
    expect(s.request).toHaveBeenCalledTimes(1);
    expect(s.feed.limit()).toEqual({ value: 25, unit: 'mph', source: 'live' });
  });

  it('keeps the pack answer through a single missed lookup', async () => {
    const s = setup((_fix, sec) => (sec === 10 ? null : HIT));
    await s.drive(20);
    expect(s.sources.slice(1)).toEqual(Array(19).fill('pack'));
    expect(s.request).not.toHaveBeenCalled();
  });

  it('hands over to live when the packed road ends, with no stale pack limit', async () => {
    const s = setup((_fix, sec) => (sec <= 30 ? HIT : null));
    await s.drive(30);
    expect(s.feed.limit()?.source).toBe('pack');
    await s.drive(PACK_HOLD_MS / 1000 + 1);
    expect(s.feed.limit()?.source).not.toBe('pack');
    await s.drive(10);
    expect(s.request).toHaveBeenCalled();
    expect(s.feed.limit()?.source).toBe('live');
  });

  it('never makes the live lookup ask more than it would alone when the pack comes and goes', async () => {
    // 10 s with a pack answer, 10 s without, for 10 minutes.
    const flapping = setup((_fix, sec) => (Math.floor(sec / 10) % 2 === 0 ? HIT : null));
    await flapping.drive(600);
    const alone = setup(() => null);
    await alone.drive(600);
    expect(flapping.request.mock.calls.length).toBeLessThanOrEqual(alone.request.mock.calls.length);
    expect(flapping.request.mock.calls.length).toBeLessThanOrEqual(
      600_000 / MIN_REQUEST_INTERVAL_MS,
    );
  });

  it('treats a lookup that throws as no pack answer', async () => {
    const s = setup(() => {
      throw new RangeError('read past the end of the pack');
    });
    await s.drive(10);
    expect(s.feed.limit()?.source).toBe('live');
  });

  it('clears everything and sends nothing while not wanted', async () => {
    const s = setup(() => HIT);
    await s.drive(5);
    await s.drive(1, false);
    expect(s.feed.limit()).toBeNull();
    const none = setup(() => null);
    await none.drive(60, false);
    expect(none.request).not.toHaveBeenCalled();
    expect(none.feed.limit()).toBeNull();
  });
});

describe('speed limit feed when stopped', () => {
  it('keeps the confirmed pack limit at a red light, and takes up no new road while stopped', async () => {
    let now = 0;
    const lookup = jest.fn((_fix: Fix): PackHit | null => HIT);
    const request = jest.fn<Request>(async (trace) => behind(trace));
    const live = createLiveSpeedLimit({ request, now: () => now });
    const onChange = jest.fn();
    const feed = createSpeedLimitFeed({ lookup, live, now: () => now, onChange });
    let at: LatLng = { lat: 38.5, lon: -121.5 };
    const step = (speed: number, heading?: number) => {
      now += 1000;
      if (speed > 0) at = destinationPoint(at, 0, speed);
      feed.update({ ...at, accuracy: 5, heading, speed, timestamp: now }, true);
    };
    step(15, 0);
    expect(onChange).not.toHaveBeenCalled();
    step(15, 0);
    // Shown on the confirming fix itself, and the host is told at once.
    expect(feed.limit()).toEqual({ value: 45, unit: 'mph', source: 'pack' });
    expect(onChange).toHaveBeenCalledTimes(1);
    // A minute at a red light: heading unknown, speed 0. The pack isn't asked, the limit stays.
    lookup.mockClear();
    for (let i = 0; i < 60; i++) step(0);
    expect(lookup).not.toHaveBeenCalled();
    expect(feed.limit()?.source).toBe('pack');
    expect(request).not.toHaveBeenCalled();

    // Stopped with nothing confirmed: nothing is taken up.
    const fresh = createSpeedLimitFeed({
      lookup,
      live: createLiveSpeedLimit({ request, now: () => now }),
      now: () => now,
    });
    for (let i = 0; i < 5; i++) {
      now += 1000;
      fresh.update({ ...at, accuracy: 5, speed: 0, timestamp: now }, true);
    }
    expect(fresh.limit()).toBeNull();
  });
});
