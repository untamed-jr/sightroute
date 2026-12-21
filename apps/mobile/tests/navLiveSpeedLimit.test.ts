import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { destinationPoint, type Fix, type LatLng } from '@sightroute/core';

import { RelayUnavailableError, type SpeedLimitAnswer, type TracePoint } from '../src/api/relay';
import {
  createLiveSpeedLimit,
  holdMeters,
  MIN_REQUEST_INTERVAL_MS,
  MIN_SPEED_MPS,
  ON_STRETCH_METERS,
  TRACE_SPACING_METERS,
} from '../src/nav/liveSpeedLimit';

type Request = (trace: TracePoint[], signal: AbortSignal) => Promise<SpeedLimitAnswer>;

const START: LatLng = { lat: 38.5, lon: -121.5 };
const SPEED = 30; // m/s, about 67 mph

/** A driver going one way at a steady speed, one fix a second. */
function driver(start = START, bearing = 0, speed = SPEED) {
  let at = start;
  let heading = bearing;
  let t = 0;
  return {
    next(): Fix {
      at = destinationPoint(at, heading, speed);
      t += 1000;
      return { lat: at.lat, lon: at.lon, accuracy: 5, heading, speed, timestamp: t };
    },
    turn(to: number) {
      heading = to;
    },
    get at() {
      return at;
    },
  };
}

function setup(opts: { answer?: (trace: TracePoint[]) => SpeedLimitAnswer } = {}) {
  let now = 0;
  const pending: Array<{
    trace: TracePoint[];
    signal: AbortSignal;
    resolve: (a: SpeedLimitAnswer) => void;
    reject: (e: unknown) => void;
  }> = [];
  const request = jest.fn<Request>(
    (trace, signal) =>
      new Promise((resolve, reject) => {
        pending.push({ trace, signal, resolve, reject });
      }),
  );
  const onChange = jest.fn();
  const live = createLiveSpeedLimit({ request, now: () => now, onChange });
  const d = driver();
  /** Drives `seconds` more, a fix a second, answering any request with `opts.answer`. */
  async function drive(seconds: number, active = true, by = d, mayAsk = true) {
    for (let i = 0; i < seconds; i++) {
      now += 1000;
      live.update(by.next(), active, mayAsk);
      if (opts.answer) await answerAll(opts.answer);
    }
  }
  async function answerAll(answer: (trace: TracePoint[]) => SpeedLimitAnswer) {
    while (pending.length > 0) {
      const p = pending.shift()!;
      p.resolve(answer(p.trace));
      await Promise.resolve();
      await Promise.resolve();
    }
  }
  return {
    live,
    request,
    pending,
    onChange,
    drive,
    answerAll,
    d,
    tick: (ms: number) => (now += ms),
  };
}

/** The matched stretch: the trace's own points (the pessimistic case: nothing ahead). */
const behind =
  (value: number | null, roadClass = 'motorway') =>
  (trace: TracePoint[]): SpeedLimitAnswer => ({
    limit: value === null ? null : { value, unit: 'mph' },
    roadClass,
    shape: trace.map(({ lat, lon }) => ({ lat, lon })),
  });

/** A stretch running `meters` ahead of the trace's last point. */
const ahead =
  (value: number, meters: number) =>
  (trace: TracePoint[]): SpeedLimitAnswer => {
    const last = trace[trace.length - 1]!;
    return {
      limit: { value, unit: 'mph' },
      roadClass: 'residential',
      shape: [last, destinationPoint(last, 0, meters)],
    };
  };

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('live speed limit', () => {
  it('while paused (a speed-limit pack answers), keeps following the road but never asks', async () => {
    const s = setup({ answer: ahead(40, 5000) });
    await s.drive(60, true, s.d, false);
    expect(s.request).not.toHaveBeenCalled();
    expect(s.live.limit()).toBeNull();
    // Unpaused: asks as soon as it may, with the trace it kept meanwhile.
    await s.drive(1);
    expect(s.request).toHaveBeenCalledTimes(1);
    expect(s.live.limit()).toEqual({ value: 40, unit: 'mph' });
    // Paused again: the answer is kept while still on that road, with no new request.
    await s.drive(30, true, s.d, false);
    expect(s.live.limit()).toEqual({ value: 40, unit: 'mph' });
    expect(s.request).toHaveBeenCalledTimes(1);
  });

  it('asks once there is a short trace, with the recent fixes oldest first', async () => {
    const s = setup();
    await s.drive(1);
    expect(s.request).not.toHaveBeenCalled();
    await s.drive(2);
    expect(s.request).toHaveBeenCalledTimes(1);
    const trace = s.request.mock.calls[0]![0];
    expect(trace.length).toBeGreaterThanOrEqual(3);
    expect(trace.length).toBeLessThanOrEqual(8);
    expect(trace[0]!.t).toBe(0);
    expect(trace.map((p) => p.bearing)).toEqual(trace.map(() => 0));
    for (let i = 1; i < trace.length; i++) expect(trace[i]!.lat).toBeGreaterThan(trace[i - 1]!.lat);
    expect(TRACE_SPACING_METERS).toBeGreaterThan(0);
  });

  it('never asks when stopped or crawling', async () => {
    const s = setup();
    await s.drive(30, true, driver(START, 0, MIN_SPEED_MPS - 0.5));
    await s.drive(30, true, driver(START, 0, 0));
    expect(s.request).not.toHaveBeenCalled();
  });

  it('shows the answer and keeps it along the road without asking again, then asks past the hold', async () => {
    const s = setup({ answer: behind(65) });
    await s.drive(3);
    expect(s.live.limit()).toEqual({ value: 65, unit: 'mph' });
    expect(s.onChange).toHaveBeenCalled();
    const hold = holdMeters('motorway');
    const seconds = Math.floor(hold / SPEED) - 2;
    await s.drive(seconds);
    expect(s.request).toHaveBeenCalledTimes(1);
    expect(s.live.limit()).toEqual({ value: 65, unit: 'mph' });
    await s.drive(4);
    expect(s.request).toHaveBeenCalledTimes(2);
    expect(s.live.limit()).toEqual({ value: 65, unit: 'mph' });
  });

  it('holds a city street for less than a freeway', () => {
    expect(holdMeters('residential')).toBeLessThan(holdMeters('primary'));
    expect(holdMeters('primary')).toBeLessThan(holdMeters('motorway'));
    expect(holdMeters(undefined)).toBe(holdMeters('residential'));
  });

  it('hides the limit past the hold until a new answer comes, never showing it stale', async () => {
    const s = setup();
    await s.drive(3);
    await s.answerAll(behind(65, 'residential'));
    expect(s.live.limit()).not.toBeNull();
    // Past the hold, and 20 s after the first request.
    await s.drive(Math.ceil(holdMeters('residential') / SPEED) + 4);
    expect(s.live.limit()).toBeNull();
    expect(s.request).toHaveBeenCalledTimes(2);
    await s.answerAll(behind(45, 'residential'));
    expect(s.live.limit()).toEqual({ value: 45, unit: 'mph' });
  });

  it('keeps the limit as long as the driver stays on a stretch that runs ahead', async () => {
    const s = setup({ answer: ahead(30, 20_000) });
    await s.drive(3);
    await s.drive(300);
    expect(s.request).toHaveBeenCalledTimes(1);
    expect(s.live.limit()).toEqual({ value: 30, unit: 'mph' });
  });

  it('drops the limit on a turn and asks again, at most once every 20 s', async () => {
    const s = setup({ answer: behind(65) });
    await s.drive(10);
    expect(s.request).toHaveBeenCalledTimes(1);
    s.d.turn(90);
    await s.drive(3);
    expect(s.live.limit()).toBeNull();
    // The turn came 13 s after the first answer: the next request waits out the 20 s.
    expect(s.request).toHaveBeenCalledTimes(1);
    await s.drive(Math.ceil(MIN_REQUEST_INTERVAL_MS / 1000));
    expect(s.request).toHaveBeenCalledTimes(2);
    expect(s.live.limit()).toEqual({ value: 65, unit: 'mph' });
  });

  it('drops the limit on a turn right after the answer, not 3 km later', async () => {
    const s = setup();
    await s.drive(3);
    await s.answerAll(behind(65));
    expect(s.live.limit()).toEqual({ value: 65, unit: 'mph' });
    s.d.turn(90);
    await s.drive(2);
    expect(s.live.limit()).toBeNull();
  });

  it('keeps the limit through a gentle bend past the stretch', async () => {
    const s = setup({ answer: behind(65) });
    await s.drive(3);
    s.d.turn(20);
    await s.drive(10);
    expect(s.live.limit()).toEqual({ value: 65, unit: 'mph' });
    expect(s.request).toHaveBeenCalledTimes(1);
  });

  it('shows no limit for a road with none known, and does not keep asking about it', async () => {
    const s = setup({ answer: behind(null, 'primary') });
    await s.drive(3);
    await s.drive(20);
    expect(s.live.limit()).toBeNull();
    expect(s.request).toHaveBeenCalledTimes(1);
  });

  it('backs off after no match, errors and 429s, and never shows a limit meanwhile', async () => {
    const noMatch = setup({ answer: () => ({ limit: null, shape: null }) });
    await noMatch.drive(3 + 50);
    expect(noMatch.request).toHaveBeenCalledTimes(1);
    await noMatch.drive(15);
    expect(noMatch.request).toHaveBeenCalledTimes(2);

    const failing = setup();
    await failing.drive(3);
    failing.pending.shift()!.reject(new RelayUnavailableError(undefined, 502));
    await Promise.resolve();
    await failing.drive(25);
    expect(failing.request).toHaveBeenCalledTimes(1);
    await failing.drive(10);
    expect(failing.request).toHaveBeenCalledTimes(2);
    failing.pending.shift()!.reject(new RelayUnavailableError(undefined, 502));
    await Promise.resolve();
    // Doubled: 60 s this time.
    await failing.drive(50);
    expect(failing.request).toHaveBeenCalledTimes(2);
    expect(failing.live.limit()).toBeNull();

    const limited = setup();
    await limited.drive(3);
    limited.pending.shift()!.reject(new RelayUnavailableError(undefined, 429));
    await Promise.resolve();
    await limited.drive(55);
    expect(limited.request).toHaveBeenCalledTimes(1);
    await limited.drive(10);
    expect(limited.request).toHaveBeenCalledTimes(2);
  });

  it('discards an answer for a road the driver is no longer on', async () => {
    const s = setup();
    await s.drive(3);
    s.d.turn(90);
    await s.drive(10);
    await s.answerAll(behind(65));
    expect(s.live.limit()).toBeNull();
    expect(ON_STRETCH_METERS).toBeGreaterThanOrEqual(25);
  });

  it('clears and cancels when it stops being needed, and ignores a late answer', async () => {
    const s = setup();
    await s.drive(3);
    const { signal } = s.pending[0]!;
    await s.drive(1, false);
    expect(signal.aborted).toBe(true);
    await s.answerAll(behind(65));
    expect(s.live.limit()).toBeNull();

    const shown = setup({ answer: behind(65) });
    await shown.drive(3);
    expect(shown.live.limit()).not.toBeNull();
    await shown.drive(1, false);
    expect(shown.live.limit()).toBeNull();
  });

  it('ignores unusable fixes', async () => {
    const s = setup();
    const d = driver();
    for (let i = 0; i < 10; i++) {
      s.tick(1000);
      s.live.update({ ...d.next(), accuracy: 500 }, true);
    }
    expect(s.request).not.toHaveBeenCalled();
  });
});
