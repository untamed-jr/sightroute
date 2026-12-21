import { describe, expect, it } from '@jest/globals';
import type { Fix } from '@sightroute/core';

import {
  AUTO_DRIVE,
  fixSpeed,
  initialAutoDrive,
  stepAutoDrive,
  type AutoDriveAction,
  type AutoDriveEvent,
  type AutoDriveState,
} from '../src/nav/autoDrive';

const MPH = 0.44704;

function fix(at: number, speed?: number, extra: Partial<Fix> = {}): Fix {
  return {
    lat: 37.77,
    lon: -122.42,
    accuracy: 5,
    timestamp: at,
    ...(speed === undefined ? {} : { speed }),
    ...extra,
  };
}

/** Runs events in order; returns the final state and every action that came out. */
function run(
  events: AutoDriveEvent[],
  state: AutoDriveState = initialAutoDrive(),
): { state: AutoDriveState; actions: Array<{ at: number; action: AutoDriveAction }> } {
  const actions: Array<{ at: number; action: AutoDriveAction }> = [];
  for (const event of events) {
    const step = stepAutoDrive(state, event);
    state = step.state;
    if (step.action) {
      const at = event.type === 'fix' ? event.fix.timestamp : event.type === 'tick' ? event.at : -1;
      actions.push({ at, action: step.action });
    }
  }
  return { state, actions };
}

/** One fix every `everyMs` from `from` until `to` (inclusive), at `speed` m/s. */
function fixes(from: number, to: number, everyMs: number, speed: number): AutoDriveEvent[] {
  const out: AutoDriveEvent[] = [];
  for (let at = from; at <= to; at += everyMs) out.push({ type: 'fix', fix: fix(at, speed) });
  return out;
}

/** A Drive that started on its own and is running. */
function autoTrip(): AutoDriveState {
  const { state, actions } = run([...fixes(0, 8_000, 2_000, 15), { type: 'tripStarted' }]);
  expect(actions.map((a) => a.action)).toEqual(['start']);
  expect(state).toMatchObject({ phase: 'trip', auto: true });
  return state;
}

describe('automatic driving alerts: starting', () => {
  it('thresholds: about 15 mph to start, under 3 mph for 2.5 minutes to stop', () => {
    expect(AUTO_DRIVE.startSpeedMps / MPH).toBeCloseTo(15, 0);
    expect(AUTO_DRIVE.stopSpeedMps / MPH).toBeCloseTo(3, 0);
    expect(AUTO_DRIVE.stopHoldMs).toBe(150_000);
  });

  it('starts after three fast fixes held for six seconds, once', () => {
    // Fixes at 0, 2, 4 s: three of them but only four seconds.
    expect(run(fixes(0, 4_000, 2_000, 10)).actions).toEqual([]);
    const { actions, state } = run(fixes(0, 20_000, 2_000, 10));
    expect(actions).toEqual([{ at: 6_000, action: 'start' }]);
    expect(state).toMatchObject({ phase: 'trip', auto: true });
  });

  it('does not start from one fast fix, however long ago the count began', () => {
    expect(
      run([
        { type: 'fix', fix: fix(0, 10) },
        { type: 'fix', fix: fix(60_000, 10) },
      ]).actions,
    ).toEqual([]);
  });

  it('starts again from zero after a slower fix (walking, a parking lot)', () => {
    const { actions } = run([
      ...fixes(0, 4_000, 2_000, 10),
      { type: 'fix', fix: fix(6_000, 5) },
      ...fixes(8_000, 12_000, 2_000, 10),
    ]);
    expect(actions).toEqual([]);
  });

  it('a quiet spell (no fix for a while: the phone stopped) starts the count again', () => {
    const { actions } = run([
      ...fixes(0, 4_000, 2_000, 10),
      { type: 'tick', at: 30_000 },
      { type: 'fix', fix: fix(31_000, 10) },
    ]);
    expect(actions).toEqual([]);
  });

  it('ignores fixes with no usable speed', () => {
    const noisy = (at: number) => fix(at, undefined, { accuracy: 500 });
    const { actions, state } = run(
      [0, 2_000, 4_000, 6_000, 8_000].map((at) => ({
        type: 'fix' as const,
        fix: noisy(at),
      })),
    );
    expect(actions).toEqual([]);
    expect(state.phase).toBe('watching');
  });

  it('never starts during a trip started by hand, and never stops it', () => {
    const { actions, state } = run([
      { type: 'tripStarted' },
      ...fixes(0, 20_000, 1_000, 20),
      ...fixes(21_000, 400_000, 1_000, 0),
    ]);
    expect(actions).toEqual([]);
    expect(state).toMatchObject({ phase: 'trip', auto: false });
  });
});

describe('automatic driving alerts: stopping', () => {
  it('a red light does not end it; parking for 2.5 minutes does', () => {
    const { actions } = run(
      [
        ...fixes(10_000, 100_000, 1_000, 13),
        // A two-minute red light.
        ...fixes(101_000, 220_000, 1_000, 0),
        ...fixes(221_000, 300_000, 1_000, 13),
        // Parked.
        ...fixes(301_000, 500_000, 1_000, 0),
      ],
      autoTrip(),
    );
    expect(actions).toEqual([{ at: 451_000, action: 'stop' }]);
  });

  it('crawling in traffic (over 3 mph) keeps it on', () => {
    const { actions } = run(fixes(10_000, 900_000, 1_000, 2), autoTrip());
    expect(actions).toEqual([]);
  });

  it('after stopping on its own it watches again, so the next drive starts it', () => {
    const parked = run(fixes(10_000, 200_000, 1_000, 0), autoTrip());
    expect(parked.state.phase).toBe('watching');
    // The trip screen leaving reports the end too: that is not an end by hand.
    const left = run([{ type: 'tripEnded' }], parked.state);
    expect(left.state.phase).toBe('watching');
    expect(run(fixes(300_000, 310_000, 2_000, 15), left.state).actions).toEqual([
      { at: 306_000, action: 'start' },
    ]);
  });
});

describe('automatic driving alerts: ended by hand', () => {
  it('stays off while still moving, and comes back once the phone has been stopped', () => {
    const ended = run([{ type: 'tripEnded' }], autoTrip());
    expect(ended.state.phase).toBe('paused');

    // Still at 40 mph: nothing starts.
    const moving = run(fixes(10_000, 120_000, 2_000, 18), ended.state);
    expect(moving.actions).toEqual([]);
    expect(moving.state.phase).toBe('paused');

    // A one-minute red light is not a stop.
    const light = run(
      [...fixes(122_000, 180_000, 2_000, 0), ...fixes(182_000, 200_000, 2_000, 18)],
      moving.state,
    );
    expect(light.state.phase).toBe('paused');

    // Parked: the map home gets no more fixes (it only does every 25 m); time passing is enough.
    const parked = run(
      [
        { type: 'fix', fix: fix(202_000, 0) },
        { type: 'tick', at: 230_000 },
        { type: 'tick', at: 300_000 },
        { type: 'tick', at: 352_000 },
      ],
      light.state,
    );
    expect(parked.actions).toEqual([]);
    expect(parked.state.phase).toBe('watching');

    // The next drive starts it again.
    expect(run(fixes(400_000, 410_000, 2_000, 15), parked.state).actions).toEqual([
      { at: 406_000, action: 'start' },
    ]);
  });

  it('a navigation trip ended mid-drive pauses it the same way', () => {
    const { state } = run([{ type: 'tripStarted' }, { type: 'tripEnded' }]);
    expect(state.phase).toBe('paused');
    expect(run(fixes(0, 60_000, 2_000, 15), state).actions).toEqual([]);
  });

  it('ended while parked, it watches again after 2.5 quiet minutes counted from the end', () => {
    const { state } = run([
      { type: 'fix', fix: fix(0, 0) },
      { type: 'tripStarted' },
      { type: 'tripEnded' },
    ]);
    // Positions from before the trip are forgotten: they say nothing about now.
    expect(state.lastFix).toBeNull();
    const first = run([{ type: 'tick', at: 200_000 }], state);
    expect(first.state.phase).toBe('paused');
    expect(run([{ type: 'tick', at: 350_000 }], first.state).state.phase).toBe('watching');
  });

  it('a trip with no fixes (in the car, say) ended at speed stays paused while moving', () => {
    const { state } = run([
      ...fixes(0, 4_000, 2_000, 20),
      { type: 'tripStarted' },
      { type: 'tripEnded' },
      { type: 'tick', at: 900_000 },
      ...fixes(905_000, 1_100_000, 2_000, 20),
    ]);
    expect(state.phase).toBe('paused');
  });
});

describe('automatic driving alerts: no usable fixes in an automatic Drive', () => {
  it('ends 2.5 minutes after the last fix with a speed (no GPS in a parking garage)', () => {
    // autoTrip's last fix with a speed is at 8 s.
    const { actions } = run(
      [
        { type: 'fix', fix: fix(9_000, undefined, { accuracy: 300 }) },
        { type: 'tick', at: 20_000 },
        { type: 'tick', at: 100_000 },
        { type: 'tick', at: 157_000 },
        { type: 'tick', at: 158_000 },
      ],
      autoTrip(),
    );
    expect(actions).toEqual([{ at: 158_000, action: 'stop' }]);
  });

  it('a fix at speed before then keeps it on', () => {
    const { actions, state } = run(
      [
        { type: 'tick', at: 100_000 },
        { type: 'fix', fix: fix(120_000, 20) },
        { type: 'tick', at: 200_000 },
      ],
      autoTrip(),
    );
    expect(actions).toEqual([]);
    expect(state.phase).toBe('trip');
  });

  it('never ends a Drive started by hand', () => {
    const { actions } = run([
      { type: 'tripStarted' },
      { type: 'fix', fix: fix(0, 0) },
      { type: 'tick', at: 1_000_000 },
    ]);
    expect(actions).toEqual([]);
  });
});

describe('fixSpeed', () => {
  const previous = { lat: 37.77, lon: -122.42, accuracy: 10, timestamp: 0 };

  it('uses the speed the phone reports', () => {
    expect(fixSpeed(fix(1_000, 12), previous)).toBe(12);
  });

  it('works it out from two accurate positions when the phone reports none (or -1)', () => {
    // About 111 m north in 10 s.
    const next = fix(10_000, -1, { lat: 37.771, accuracy: 10 });
    expect(fixSpeed(next, previous)).toBeCloseTo(11.1, 0);
  });

  it('gives up on inaccurate positions, ones too far apart in time, or no previous one', () => {
    expect(fixSpeed(fix(10_000, undefined, { lat: 37.771, accuracy: 200 }), previous)).toBe(
      undefined,
    );
    expect(fixSpeed(fix(60_000, undefined, { lat: 37.771 }), previous)).toBe(undefined);
    expect(fixSpeed(fix(10_000), null)).toBe(undefined);
  });
});
