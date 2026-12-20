import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { LiveActivityCommands, LiveActivityState } from '../modules/live-activity';
import { LIVE_ACTIVITY_TEXT } from '../src/liveActivity/content';
import {
  ARRIVED_DISMISS_SECONDS,
  createLiveActivitySession,
  endLeftoverLiveActivity,
  isLiveActivitySupported,
  START_RETRY_MS,
} from '../src/liveActivity/session';
import {
  HEARTBEAT_INTERVAL_MS,
  QUIET_UPDATE_INTERVAL_MS,
  STALE_AFTER_SECONDS,
} from '../src/liveActivity/throttle';

const turn: LiveActivityState = {
  symbol: 'arrow.turn.up.right',
  instruction: 'Turn right onto Main Street',
  distance: '0.3 mi',
  arrivalEpochSeconds: 1000,
  remaining: '12 min',
};
const arrived: LiveActivityState = { symbol: 'mappin.circle.fill', instruction: 'You’ve arrived' };

function fakeNative(options: { supported?: boolean; enabled?: boolean; starts?: boolean } = {}) {
  const calls: string[] = [];
  const state = { supported: true, enabled: true, starts: true, ...options };
  const native: LiveActivityCommands = {
    isSupported: () => state.supported,
    isEnabled: () => state.enabled,
    start: jest.fn<LiveActivityCommands['start']>(async (_text, s) => {
      calls.push(`start ${s.instruction}`);
      return state.starts;
    }),
    update: jest.fn<LiveActivityCommands['update']>(async (s) => {
      calls.push(`update ${s.distance ?? s.instruction}`);
    }),
    end: jest.fn<LiveActivityCommands['end']>(async (s, seconds) => {
      calls.push(`end ${s ? s.instruction : 'null'} ${seconds}`);
    }),
  };
  return { native, calls, state };
}

/** Lets the queued native calls and their answers run. */
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('Live Activity session', () => {
  let now = 0;
  const deps = { now: () => now };

  beforeEach(() => {
    jest.useFakeTimers();
    now = 0;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function advance(ms: number) {
    now += ms;
    jest.advanceTimersByTime(ms);
    await settle();
  }

  it('starts the activity with the first content, without a push token to send anywhere', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    expect(calls).toEqual(['start Turn right onto Main Street']);
    expect(native.start).toHaveBeenCalledWith(LIVE_ACTIVITY_TEXT, turn, STALE_AFTER_SECONDS);
    session.finish();
  });

  it('sends a new maneuver at once and a new distance only after the quiet interval', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    calls.length = 0;

    now += 1000;
    session.sync({ ...turn, distance: '0.2 mi' }, true);
    await settle();
    expect(calls).toEqual([]);

    now += 1000;
    session.sync({ ...turn, distance: '0.1 mi' }, true);
    await settle();
    expect(calls).toEqual([]);

    // No further fix: the timer sends the latest held-back distance, once.
    await advance(QUIET_UPDATE_INTERVAL_MS);
    expect(calls).toEqual(['update 0.1 mi']);

    now += 500;
    session.sync({ ...turn, instruction: 'Turn left onto Oak Avenue', distance: '0.5 mi' }, true);
    await settle();
    expect(calls).toEqual(['update 0.1 mi', 'update 0.5 mi']);
    expect(native.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ instruction: 'Turn left onto Oak Avenue' }),
      STALE_AFTER_SECONDS,
    );
    session.finish();
  });

  it('repeats the content as a heartbeat while nothing changes, so it never goes stale', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    calls.length = 0;
    await advance(HEARTBEAT_INTERVAL_MS - 2000);
    expect(calls).toEqual([]);
    await advance(2000);
    expect(calls).toEqual(['update 0.3 mi']);
    await advance(HEARTBEAT_INTERVAL_MS);
    expect(calls).toHaveLength(2);
    session.finish();
  });

  it('removes the activity at once when the trip ends, and sends nothing after', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    session.finish();
    session.finish();
    session.sync({ ...turn, instruction: 'Late' }, true);
    await advance(HEARTBEAT_INTERVAL_MS * 3);
    expect(calls).toEqual(['start Turn right onto Main Street', 'end null 0']);
  });

  it('leaves the arrival on the Lock Screen for a while, then lets iOS remove it', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    session.finish(arrived);
    // The trip screen going away afterwards does not cut the arrival short.
    session.finish();
    await settle();
    expect(calls[1]).toBe(`end You’ve arrived ${ARRIVED_DISMISS_SECONDS}`);
    expect(calls).toHaveLength(2);
  });

  it('ends an activity that is still starting, in order', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    session.finish();
    await advance(HEARTBEAT_INTERVAL_MS);
    expect(calls).toEqual(['start Turn right onto Main Street', 'end null 0']);
  });

  it('removes the activity when the setting is turned off mid-trip and starts one when it is turned on', async () => {
    const { native, calls } = fakeNative();
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, false);
    await settle();
    expect(calls).toEqual([]);

    session.sync(turn, true);
    await settle();
    session.sync(turn, false);
    await settle();
    expect(calls).toEqual(['start Turn right onto Main Street', 'end null 0']);

    session.sync(turn, true);
    await settle();
    expect(calls).toHaveLength(3);
    expect(calls[2]).toBe('start Turn right onto Main Street');
    session.finish();
  });

  it('asks again later when iOS refuses to start (the app was in the background)', async () => {
    const { native, calls, state } = fakeNative({ starts: false });
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    now += 1000;
    session.sync(turn, true);
    await settle();
    expect(calls).toEqual(['start Turn right onto Main Street']);

    state.starts = true;
    now += START_RETRY_MS;
    session.sync(turn, true);
    await settle();
    expect(calls).toHaveLength(2);
    // Nothing was started the first time, so the end of the trip has one activity to remove.
    session.finish();
    await settle();
    expect(calls[2]).toBe('end null 0');
  });

  it('leaves a newer trip’s activity alone when an older trip’s session ends', async () => {
    // A trip started in the car while the phone's trip screen is still closing, or the reverse.
    const { native, calls } = fakeNative();
    const older = createLiveActivitySession(native, deps);
    const newer = createLiveActivitySession(native, deps);
    older.sync(turn, true);
    await settle();
    newer.sync({ ...turn, instruction: 'Head north' }, true);
    await settle();
    older.finish();
    await settle();
    expect(calls).toEqual(['start Turn right onto Main Street', 'start Head north']);

    // The older session is silent from then on; the newer one still updates and ends.
    older.sync({ ...turn, instruction: 'Stale' }, true);
    newer.sync({ ...turn, instruction: 'Turn left' }, true);
    await settle();
    expect(calls[2]).toBe('update 0.3 mi');
    newer.finish();
    await settle();
    expect(calls).toHaveLength(4);
    expect(calls[3]).toBe('end null 0');
  });

  it('does not start while the driver has Live Activities off in the Settings app', async () => {
    const { native, calls } = fakeNative({ enabled: false });
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    session.finish();
    await settle();
    expect(calls).toEqual([]);
  });

  it('does nothing in a build without the extension, on Android, or in tests', async () => {
    const { native, calls } = fakeNative({ supported: false });
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    session.finish(arrived);
    await settle();
    expect(calls).toEqual([]);
    expect(isLiveActivitySupported(native)).toBe(false);
    expect(isLiveActivitySupported(null)).toBe(false);

    const none = createLiveActivitySession(null, deps);
    expect(() => {
      none.sync(turn, true);
      none.finish();
    }).not.toThrow();
  });

  it('survives a native call that fails', async () => {
    const { native, calls } = fakeNative();
    (native.update as jest.Mock<LiveActivityCommands['update']>).mockRejectedValueOnce(
      new Error('boom'),
    );
    const session = createLiveActivitySession(native, deps);
    session.sync(turn, true);
    await settle();
    session.sync({ ...turn, instruction: 'Turn left' }, true);
    await settle();
    session.finish();
    await settle();
    expect(calls[calls.length - 1]).toBe('end null 0');
  });

  it('clears an activity left by a killed app when the app starts', async () => {
    const { native, calls } = fakeNative();
    endLeftoverLiveActivity(native);
    await settle();
    expect(calls).toEqual(['end null 0']);

    const unsupported = fakeNative({ supported: false });
    endLeftoverLiveActivity(unsupported.native);
    endLeftoverLiveActivity(null);
    expect(unsupported.calls).toEqual([]);
  });
});
