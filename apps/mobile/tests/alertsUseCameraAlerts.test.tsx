import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  CameraIndex,
  createAlertEngine,
  type AlertEngineOptions,
  type AlertEvent,
  type Camera,
} from '@sightroute/core';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { AlertCard } from '../src/alerts/AlertCard';
import { createRouteAlertFilter, nearestCameraAhead, routeCameraIds } from '../src/alerts/nearest';
import {
  useCameraAlerts,
  type AlertSettings,
  type CameraAlertDeps,
} from '../src/alerts/useCameraAlerts';
import type { SpeechLine } from '../src/nav/speechQueue';
import { DEG_PER_METER, eastRoute, fixAt } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined) }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  NotificationFeedbackType: { Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('../src/alerts/sounds', () => ({
  playAlertSound: jest.fn(),
  SOUND_DURATION_MS: { chime: 700, soft: 350 },
}));

const settings: AlertSettings = {
  alertTypes: ['alpr', 'speed', 'red_light'],
  alertDistanceMeters: 500,
  alertSound: true,
  alertVoice: true,
  alertHaptics: true,
  units: 'imperial',
};

/** A camera on the equator `eastMeters` east of the origin. */
function cam(id: string, eastMeters: number, type: Camera['type'] = 'alpr'): Camera {
  return { id, lat: 0, lon: eastMeters * DEG_PER_METER, type };
}

function harness() {
  const index = new CameraIndex([]);
  let next: AlertEvent[] = [];
  const engineOptions: AlertEngineOptions[] = [];
  const said: SpeechLine[] = [];
  const deps = {
    createEngine: jest.fn((_index: () => CameraIndex, opts: AlertEngineOptions) => {
      engineOptions.push(opts);
      return {
        update: () => {
          const events = next;
          next = [];
          return events;
        },
        reset: () => undefined,
      };
    }),
    playSound: jest.fn(),
    say: jest.fn((line: SpeechLine) => {
      said.push(line);
    }),
    silence: jest.fn(),
    haptic: jest.fn(),
    notify: jest.fn<CameraAlertDeps['notify']>(() => false),
    clearNotification: jest.fn(),
    isCallActive: jest.fn(() => false),
    now: () => 1000,
  } satisfies CameraAlertDeps;
  return {
    index,
    deps,
    said,
    engineOptions,
    /** Events the fake engine returns for the next fix. */
    emit: (...events: AlertEvent[]) => {
      next = events;
    },
  };
}

const textOf = (line: SpeechLine) => (typeof line.text === 'function' ? line.text() : line.text);

describe('useCameraAlerts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('builds one engine that reads the alert types and distance from the current settings', async () => {
    const h = harness();
    const read = () => {
      const { types, distanceMeters } = h.engineOptions[0]!;
      return {
        types: typeof types === 'function' ? types() : types,
        distanceMeters: typeof distanceMeters === 'function' ? distanceMeters() : distanceMeters,
      };
    };
    const { rerender } = await renderHook(
      ({ s }: { s: AlertSettings }) => useCameraAlerts(h.index, s, { deps: h.deps }),
      { initialProps: { s: { ...settings, alertTypes: ['alpr'], alertDistanceMeters: 800 } } },
    );
    expect(h.engineOptions).toEqual([
      {
        types: expect.any(Function),
        distanceMeters: expect.any(Function),
        isCandidate: expect.any(Function),
      },
    ]);
    expect(read()).toEqual({ types: ['alpr'], distanceMeters: 800 });

    // Changed in Settings during the trip: the same engine, reading the new values.
    await rerender({ s: { ...settings, alertTypes: ['speed'], alertDistanceMeters: 300 } });
    expect(h.deps.createEngine).toHaveBeenCalledTimes(1);
    expect(read()).toEqual({ types: ['speed'], distanceMeters: 300 });
  });

  it('approach: chime, then the voice line after the chime, a warning vibration and the card', async () => {
    const h = harness();
    const camera = cam('c1', 152);
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera, distanceMeters: 152 });
    await act(async () => result.current.handleFix(fixAt(0)));

    expect(h.deps.playSound).toHaveBeenCalledWith('chime');
    expect(h.deps.haptic).toHaveBeenCalledWith('warning');
    expect(h.said).toHaveLength(1);
    expect(h.said[0]).toMatchObject({ priority: 'camera', notBefore: 1000 + 700 + 150 });
    expect(textOf(h.said[0]!)).toBe('License plate camera ahead, 500 feet');
    expect(result.current.alert).toMatchObject({ camera, distanceMeters: 152 });
  });

  it('during a phone call: the card, the vibration and a silent notification, no sound', async () => {
    const h = harness();
    const { result } = await renderHook(() =>
      useCameraAlerts(h.index, { ...settings, alertNotifications: true }, { deps: h.deps }),
    );
    h.deps.isCallActive.mockReturnValue(true);
    const camera = cam('c1', 152);
    h.emit({ kind: 'approach', camera, distanceMeters: 152 });
    await act(async () => result.current.handleFix(fixAt(0)));
    h.emit({ kind: 'reminder', camera, distanceMeters: 150 });
    await act(async () => result.current.handleFix(fixAt(1)));

    expect(h.deps.playSound).not.toHaveBeenCalled();
    expect(h.deps.say).not.toHaveBeenCalled();
    expect(h.deps.notify).toHaveBeenCalledWith(camera, expect.any(Number), 'imperial', false);
    expect(h.deps.haptic.mock.calls).toEqual([['warning'], ['light']]);
    expect(result.current.alert).toMatchObject({ camera });

    // After the call the next camera sounds as usual; the first is not announced late.
    h.deps.isCallActive.mockReturnValue(false);
    h.emit({ kind: 'approach', camera: cam('c2', 200), distanceMeters: 200 });
    await act(async () => result.current.handleFix(fixAt(2)));
    expect(h.deps.playSound.mock.calls).toEqual([['chime']]);
    expect(h.said.map((line) => line.key)).toEqual(['camera:c2']);
  });

  it('the voice line uses the distance at the moment it is spoken, and is stale once passed', async () => {
    const h = harness();
    const camera = cam('c1', 400);
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera, distanceMeters: 400 });
    await act(async () => result.current.handleFix(fixAt(0)));
    await act(async () => result.current.handleFix(fixAt(248)));
    expect(textOf(h.said[0]!)).toBe('License plate camera ahead, 500 feet');
    expect(h.said[0]!.isStale?.()).toBe(false);

    h.emit({ kind: 'passed', camera, distanceMeters: 20 });
    await act(async () => result.current.handleFix(fixAt(420)));
    expect(h.said[0]!.isStale?.()).toBe(true);
    expect(textOf(h.said[0]!)).toBeNull();
    expect(result.current.alert).toBeNull();
  });

  it('counts the card distance down on every fix', async () => {
    const h = harness();
    const camera = cam('c1', 500);
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera, distanceMeters: 500 });
    await act(async () => result.current.handleFix(fixAt(0)));
    await act(async () => result.current.handleFix(fixAt(100)));
    expect(result.current.alert?.distanceMeters).toBeCloseTo(400, 0);
    await act(async () => result.current.handleFix(fixAt(350)));
    expect(result.current.alert?.distanceMeters).toBeCloseTo(150, 0);
  });

  describe('Lock Screen and Apple Watch notifications', () => {
    const on = { ...settings, alertNotifications: true };

    it('posts one per camera, on approach only, when turned on', async () => {
      const h = harness();
      const { result } = await renderHook(() => useCameraAlerts(h.index, on, { deps: h.deps }));
      const first = cam('c1', 400);
      h.emit({ kind: 'approach', camera: first, distanceMeters: 400 });
      await act(async () => result.current.handleFix(fixAt(0)));
      expect(h.deps.notify).toHaveBeenCalledTimes(1);
      expect(h.deps.notify).toHaveBeenCalledWith(first, 400, 'imperial', true);

      // A reminder for the same camera is not a second alert.
      h.emit({ kind: 'reminder', camera: first, distanceMeters: 150 });
      await act(async () => result.current.handleFix(fixAt(250)));
      expect(h.deps.notify).toHaveBeenCalledTimes(1);

      const second = cam('c2', 700, 'speed');
      h.emit({ kind: 'approach', camera: second, distanceMeters: 450 });
      await act(async () => result.current.handleFix(fixAt(260)));
      expect(h.deps.notify).toHaveBeenCalledTimes(2);
      expect(h.deps.notify).toHaveBeenLastCalledWith(second, 450, 'imperial', true);
    });

    it('posts nothing while the setting is off', async () => {
      const h = harness();
      const { result } = await renderHook(() =>
        useCameraAlerts(h.index, settings, { deps: h.deps }),
      );
      h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
      await act(async () => result.current.handleFix(fixAt(0)));
      expect(h.deps.notify).not.toHaveBeenCalled();
    });

    it('is silent while the trip is muted', async () => {
      const h = harness();
      const { result } = await renderHook(() =>
        useCameraAlerts(h.index, on, { deps: h.deps, muted: true }),
      );
      h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
      await act(async () => result.current.handleFix(fixAt(0)));
      expect(h.deps.notify).toHaveBeenCalledWith(expect.anything(), 400, 'imperial', false);
    });

    it('is silent when alert sounds are turned off', async () => {
      const h = harness();
      const quiet = { ...on, alertSound: false };
      const { result } = await renderHook(() => useCameraAlerts(h.index, quiet, { deps: h.deps }));
      h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
      await act(async () => result.current.handleFix(fixAt(0)));
      expect(h.deps.notify).toHaveBeenCalledWith(expect.anything(), 400, 'imperial', false);
    });

    it('plays no chime over a notification that sounds, and the voice still follows', async () => {
      const h = harness();
      h.deps.notify.mockReturnValue(true);
      const { result } = await renderHook(() => useCameraAlerts(h.index, on, { deps: h.deps }));
      h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
      await act(async () => result.current.handleFix(fixAt(0)));
      expect(h.deps.notify).toHaveBeenCalledTimes(1);
      expect(h.deps.playSound).not.toHaveBeenCalled();
      expect(h.deps.say).toHaveBeenCalledTimes(1);
      // After the notification's sound, as it would be after the chime.
      expect(h.said[0]!.notBefore).toBeGreaterThan(1000);
    });

    it('plays the chime when no notification was posted (the app on screen)', async () => {
      const h = harness();
      h.deps.notify.mockReturnValue(false);
      const { result } = await renderHook(() => useCameraAlerts(h.index, on, { deps: h.deps }));
      h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
      await act(async () => result.current.handleFix(fixAt(0)));
      expect(h.deps.playSound).toHaveBeenCalledWith('chime');
    });

    it('takes a camera’s notification away when the card gives up on it, too', async () => {
      const h = harness();
      const { result } = await renderHook(() => useCameraAlerts(h.index, on, { deps: h.deps }));
      h.emit({ kind: 'approach', camera: cam('c1', 300), distanceMeters: 300 });
      await act(async () => result.current.handleFix(fixAt(0)));
      // Driving away without the engine ever saying "passed".
      await act(async () => result.current.handleFix(fixAt(-400)));
      expect(result.current.alert).toBeNull();
      expect(h.deps.clearNotification).toHaveBeenCalledWith('c1');
    });

    it('takes a camera’s notification away once it is passed, and the rest when the trip ends', async () => {
      const h = harness();
      const { result, unmount } = await renderHook(() =>
        useCameraAlerts(h.index, on, { deps: h.deps }),
      );
      const first = cam('c1', 300);
      h.emit({ kind: 'approach', camera: first, distanceMeters: 300 });
      await act(async () => result.current.handleFix(fixAt(0)));
      h.emit({ kind: 'passed', camera: first, distanceMeters: 20 });
      await act(async () => result.current.handleFix(fixAt(320)));
      expect(h.deps.clearNotification).toHaveBeenCalledWith('c1');

      h.emit({ kind: 'approach', camera: cam('c2', 700), distanceMeters: 380 });
      await act(async () => result.current.handleFix(fixAt(330)));
      expect(h.deps.clearNotification).toHaveBeenCalledTimes(1);
      await unmount();
      expect(h.deps.clearNotification).toHaveBeenCalledTimes(2);
      expect(h.deps.clearNotification).toHaveBeenLastCalledWith('c2');
    });
  });

  it('reminder: a soft chime and a light vibration, no voice', async () => {
    const h = harness();
    const camera = cam('c1', 500);
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera, distanceMeters: 500 });
    await act(async () => result.current.handleFix(fixAt(0)));
    jest.clearAllMocks();
    h.emit({ kind: 'reminder', camera, distanceMeters: 150 });
    await act(async () => result.current.handleFix(fixAt(350)));
    expect(h.deps.playSound).toHaveBeenCalledTimes(1);
    expect(h.deps.playSound).toHaveBeenCalledWith('soft');
    expect(h.deps.haptic).toHaveBeenCalledWith('light');
    expect(h.deps.say).not.toHaveBeenCalled();
  });

  it('respects the sound, voice and vibration settings', async () => {
    const camera = cam('c1', 300);
    const cases: Array<[Partial<AlertSettings>, { sound: number; voice: number; haptic: number }]> =
      [
        [{ alertSound: false }, { sound: 0, voice: 1, haptic: 1 }],
        [{ alertVoice: false }, { sound: 1, voice: 0, haptic: 1 }],
        [{ alertHaptics: false }, { sound: 1, voice: 1, haptic: 0 }],
        [
          { alertSound: false, alertVoice: false, alertHaptics: false },
          { sound: 0, voice: 0, haptic: 0 },
        ],
      ];
    for (const [override, expected] of cases) {
      const h = harness();
      const s = { ...settings, ...override };
      const { result } = await renderHook(() => useCameraAlerts(h.index, s, { deps: h.deps }));
      h.emit({ kind: 'approach', camera, distanceMeters: 300 });
      await act(async () => result.current.handleFix(fixAt(0)));
      h.emit({ kind: 'reminder', camera, distanceMeters: 150 });
      await act(async () => result.current.handleFix(fixAt(150)));

      expect(h.deps.playSound).toHaveBeenCalledTimes(expected.sound * 2);
      expect(h.deps.say).toHaveBeenCalledTimes(expected.voice);
      expect(h.deps.haptic).toHaveBeenCalledTimes(expected.haptic * 2);
      // The card shows whatever the settings are.
      expect(result.current.alert?.camera.id).toBe('c1');
    }
  });

  it('without the chime the voice does not wait', async () => {
    const h = harness();
    const s = { ...settings, alertSound: false };
    const { result } = await renderHook(() => useCameraAlerts(h.index, s, { deps: h.deps }));
    h.emit({ kind: 'approach', camera: cam('c1', 300), distanceMeters: 300 });
    await act(async () => result.current.handleFix(fixAt(0)));
    expect(h.said[0]!.notBefore).toBeUndefined();
  });

  it('mute silences chime and voice but keeps vibration and the card, and stops current speech', async () => {
    const h = harness();
    const { result, rerender } = await renderHook(
      ({ muted }: { muted: boolean }) =>
        useCameraAlerts(h.index, settings, { deps: h.deps, muted }),
      { initialProps: { muted: true } },
    );
    expect(h.deps.silence).toHaveBeenCalledTimes(1);
    h.emit({ kind: 'approach', camera: cam('c1', 300), distanceMeters: 300 });
    await act(async () => result.current.handleFix(fixAt(0)));
    expect(h.deps.playSound).not.toHaveBeenCalled();
    expect(h.deps.say).not.toHaveBeenCalled();
    expect(h.deps.haptic).toHaveBeenCalledWith('warning');
    expect(result.current.alert?.camera.id).toBe('c1');

    await rerender({ muted: false });
    h.emit({ kind: 'approach', camera: cam('c2', 600), distanceMeters: 400 });
    await act(async () => result.current.handleFix(fixAt(200)));
    expect(h.deps.playSound).toHaveBeenCalledWith('chime');
    expect(h.deps.say).toHaveBeenCalledTimes(1);
  });

  it('two cameras at once: one chime, one voice line, nearest on the card, then the other', async () => {
    const h = harness();
    const near = cam('near', 200, 'red_light');
    const far = cam('far', 260, 'alpr');
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit(
      { kind: 'approach', camera: near, distanceMeters: 200 },
      { kind: 'approach', camera: far, distanceMeters: 260 },
    );
    await act(async () => result.current.handleFix(fixAt(0)));
    expect(h.deps.playSound).toHaveBeenCalledTimes(1);
    expect(h.deps.say).toHaveBeenCalledTimes(1);
    expect(textOf(h.said[0]!)).toBe('Red light camera ahead, 700 feet');
    expect(result.current.alert?.camera.id).toBe('near');

    h.emit({ kind: 'passed', camera: near, distanceMeters: 15 });
    await act(async () => result.current.handleFix(fixAt(215)));
    expect(result.current.alert?.camera.id).toBe('far');
  });

  it('dismiss hides the card for that camera only', async () => {
    const h = harness();
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
    await act(async () => result.current.handleFix(fixAt(0)));
    await act(async () => result.current.dismiss());
    expect(result.current.alert).toBeNull();
    await act(async () => result.current.handleFix(fixAt(100)));
    expect(result.current.alert).toBeNull();

    h.emit({ kind: 'approach', camera: cam('c2', 600), distanceMeters: 450 });
    await act(async () => result.current.handleFix(fixAt(150)));
    expect(result.current.alert?.camera.id).toBe('c2');
  });

  it('drops the card when the driver moves away without a passed event', async () => {
    const h = harness();
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
    await act(async () => result.current.handleFix(fixAt(0)));
    await act(async () => result.current.handleFix(fixAt(100)));
    // Turned around: 160 m further away than the closest point.
    await act(async () => result.current.handleFix(fixAt(-60)));
    expect(result.current.alert).toBeNull();
  });

  it('ignores unusable fixes and does nothing without camera data', async () => {
    const h = harness();
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera: cam('c1', 400), distanceMeters: 400 });
    await act(async () => result.current.handleFix(fixAt(0, 0, { accuracy: 500 })));
    expect(h.deps.playSound).not.toHaveBeenCalled();

    const none = harness();
    const { result: empty } = await renderHook(() =>
      useCameraAlerts(null, settings, { deps: none.deps }),
    );
    await act(async () => empty.current.handleFix(fixAt(0)));
    expect(none.deps.createEngine).not.toHaveBeenCalled();
    expect(empty.current.alert).toBeNull();
  });

  it('route mode: the engine is asked about the set that came with the fix it is working on', async () => {
    const onRoute = cam('on-route', 300);
    const parallel = cam('parallel', 320, 'speed');
    // What the engine's filter answers while it handles each fix: no render, effect or state
    // update comes between a fix and its set.
    const during: Array<{ onRoute: boolean; parallel: boolean }> = [];
    const h = harness();
    const createEngine = jest.fn((_index: () => CameraIndex, opts: AlertEngineOptions) => ({
      update: (): AlertEvent[] => {
        during.push({
          onRoute: opts.isCandidate!(onRoute),
          parallel: opts.isCandidate!(parallel),
        });
        return [];
      },
      reset: () => undefined,
    }));
    const { result } = await renderHook(() =>
      useCameraAlerts(h.index, settings, { deps: { ...h.deps, createEngine } }),
    );
    // One `act`, so nothing renders between the fixes: on the route from the first fix, off
    // the route (or Drive mode) with no filter, then a reroute with a new set.
    await act(async () => {
      result.current.handleFix(fixAt(0), new Set(['on-route']));
      result.current.handleFix(fixAt(10), null);
      result.current.handleFix(fixAt(20), new Set(['parallel']));
      result.current.handleFix(fixAt(30));
    });
    expect(during).toEqual([
      { onRoute: true, parallel: false },
      { onRoute: true, parallel: true },
      { onRoute: false, parallel: true },
      { onRoute: true, parallel: true },
    ]);
    expect(createEngine).toHaveBeenCalledTimes(1);
  });

  describe('route mode with the real engine', () => {
    /** A camera `east` meters along the route and `north` meters off it. */
    const at = (id: string, east: number, north = 0): Camera => ({
      id,
      lat: north * DEG_PER_METER,
      lon: east * DEG_PER_METER,
      type: 'alpr',
    });
    type Ids = ReadonlySet<string> | null;

    /** `ids` is the set sent with each fix from now on, as the trip screen does. */
    async function start(cameras: Camera[], ids: Ids, initial: AlertSettings = settings) {
      const h = harness();
      const index = new CameraIndex(cameras);
      const createEngine = jest.fn(createAlertEngine);
      const deps = { ...h.deps, createEngine };
      let only = ids;
      const hook = await renderHook(
        ({ s }: { s: AlertSettings }) => useCameraAlerts(index, s, { deps }),
        { initialProps: { s: initial } },
      );
      const fix = (f: ReturnType<typeof fixAt>) =>
        act(async () => hook.result.current.handleFix(f, only));
      const drive = async (from: number, to: number, step = 50) => {
        for (let x = from; x <= to; x += step) await fix(fixAt(x));
      };
      const setOnly = (next: Ids) => {
        only = next;
      };
      return { h, hook, fix, drive, setOnly, createEngine };
    }

    it('a camera on a parallel street is silent on the route, and alerts when the driver leaves the route toward it', async () => {
      const { h, hook, fix, drive, setOnly } = await start(
        [at('parallel', 600, 200), at('on-route', 1500)],
        new Set(['on-route']),
      );
      // In range of `parallel` and with it ahead from about x = 150.
      await drive(0, 400);
      expect(h.deps.playSound).not.toHaveBeenCalled();
      expect(h.deps.say).not.toHaveBeenCalled();
      expect(h.deps.haptic).not.toHaveBeenCalled();
      expect(hook.result.current.alert).toBeNull();

      // Off the route: the filter is lifted, and the driver turns north-east toward it.
      setOnly(null);
      await fix(fixAt(400, 0, { heading: 45 }));
      expect(hook.result.current.alert?.camera.id).toBe('parallel');
      expect(hook.result.current.alert?.distanceMeters).toBeCloseTo(283, 0);
      expect(h.deps.playSound).toHaveBeenCalledTimes(1);
      expect(h.deps.playSound).toHaveBeenCalledWith('chime');
      expect(h.deps.haptic).toHaveBeenCalledWith('warning');
      expect(textOf(h.said[0]!)).toBe('License plate camera ahead, 900 feet');
    });

    it('going off the route and back does not alert twice for a camera on the route', async () => {
      const ids = new Set(['on-route']);
      const { h, hook, drive, setOnly } = await start([at('on-route', 800)], ids);
      await drive(0, 400);
      expect(hook.result.current.alert?.camera.id).toBe('on-route');
      expect(h.deps.say).toHaveBeenCalledTimes(1);

      setOnly(null);
      await drive(450, 500);
      setOnly(ids);
      await drive(550, 600);
      expect(h.deps.say).toHaveBeenCalledTimes(1);
      expect(h.deps.playSound.mock.calls).toEqual([['chime']]);
      expect(hook.result.current.alert?.camera.id).toBe('on-route');

      // The pass finishes as usual: the reminder, then the card goes.
      await drive(650, 900);
      expect(h.deps.playSound.mock.calls).toEqual([['chime'], ['soft']]);
      expect(hook.result.current.alert).toBeNull();
    });

    it('a reroute changes which cameras alert without alerting again for one already announced', async () => {
      const { h, hook, drive, setOnly, createEngine } = await start(
        [at('shared', 700), at('new-only', 1300), at('old-only', 2000)],
        new Set(['shared', 'old-only']),
      );
      await drive(0, 400);
      expect(hook.result.current.alert?.camera.id).toBe('shared');

      // Off route, then the new route: `shared` is still on it, `new-only` is added.
      setOnly(null);
      await drive(450, 450);
      setOnly(new Set(['shared', 'new-only']));
      await drive(500, 750);
      expect(h.deps.say).toHaveBeenCalledTimes(1);
      expect(h.deps.playSound.mock.calls).toEqual([['chime'], ['soft']]);

      await drive(800, 1700);
      expect(h.said.map((line) => line.key)).toEqual(['camera:shared', 'camera:new-only']);
      // `old-only` is no longer on the route: 300 m ahead, and silent.
      expect(hook.result.current.alert).toBeNull();
      expect(createEngine).toHaveBeenCalledTimes(1);
    });

    it('the first fix of a route trip is already filtered', async () => {
      // 283 m away, ahead and in range at the very first fix, but not on the route.
      const { h, hook, fix } = await start([at('parallel', 200, 200)], new Set<string>());
      await fix(fixAt(0, 0, { heading: 45 }));
      expect(h.deps.playSound).not.toHaveBeenCalled();
      expect(hook.result.current.alert).toBeNull();
    });
  });

  describe('settings changed during a trip, with the real engine', () => {
    const at = (id: string, east: number, type: Camera['type'] = 'alpr'): Camera =>
      cam(id, east, type);

    async function start(cameras: Camera[]) {
      const h = harness();
      const index = new CameraIndex(cameras);
      const createEngine = jest.fn(createAlertEngine);
      const deps = { ...h.deps, createEngine };
      const hook = await renderHook(
        ({ s }: { s: AlertSettings }) => useCameraAlerts(index, s, { deps }),
        { initialProps: { s: settings } },
      );
      const drive = async (from: number, to: number, step = 50) => {
        for (let x = from; x <= to; x += step) {
          await act(async () => hook.result.current.handleFix(fixAt(x)));
        }
      };
      const change = (patch: Partial<AlertSettings>) =>
        hook.rerender({ s: { ...settings, ...patch } });
      return { h, hook, drive, change, createEngine };
    }

    it('a new alert distance or type list does not announce the camera on the card again', async () => {
      const { h, hook, drive, change, createEngine } = await start([at('c1', 800)]);
      await drive(0, 400);
      expect(hook.result.current.alert?.camera.id).toBe('c1');
      expect(h.said.map((line) => line.key)).toEqual(['camera:c1']);

      await change({ alertDistanceMeters: 800 });
      // The card is still there the moment the setting changes.
      expect(hook.result.current.alert?.camera.id).toBe('c1');
      await drive(450, 500);
      await change({ alertDistanceMeters: 300, alertTypes: ['alpr', 'speed'] });
      expect(hook.result.current.alert?.camera.id).toBe('c1');
      await drive(550, 600);

      expect(createEngine).toHaveBeenCalledTimes(1);
      expect(h.said.map((line) => line.key)).toEqual(['camera:c1']);
      expect(h.deps.playSound.mock.calls).toEqual([['chime']]);
      expect(h.deps.haptic.mock.calls).toEqual([['warning']]);
      expect(hook.result.current.alert?.distanceMeters).toBeCloseTo(200, 0);

      // The pass finishes as usual: the reminder, then the card goes.
      await drive(650, 900);
      expect(h.deps.playSound.mock.calls).toEqual([['chime'], ['soft']]);
      expect(hook.result.current.alert).toBeNull();
    });

    it('a new alert distance applies to the next camera', async () => {
      const { h, hook, drive, change } = await start([at('c1', 2000)]);
      await drive(0, 1000);
      expect(h.deps.say).not.toHaveBeenCalled();
      await change({ alertDistanceMeters: 800 });
      await drive(1050, 1250);
      // 750 m away: inside the new 800 m, well outside the old 500 m.
      expect(h.said.map((line) => line.key)).toEqual(['camera:c1']);
      expect(hook.result.current.alert?.distanceMeters).toBeCloseTo(750, 0);
    });

    it('a newly enabled type alerts normally', async () => {
      const { h, hook, drive, change } = await start([at('s1', 800, 'speed')]);
      await change({ alertTypes: ['alpr'] });
      await drive(0, 400);
      expect(h.deps.playSound).not.toHaveBeenCalled();
      expect(hook.result.current.alert).toBeNull();

      await change({ alertTypes: ['alpr', 'speed'] });
      await drive(450, 450);
      expect(hook.result.current.alert?.camera.id).toBe('s1');
      expect(h.deps.playSound.mock.calls).toEqual([['chime']]);
      expect(textOf(h.said[0]!)).toBe('Speed camera ahead, a quarter mile');
      await drive(500, 900);
      expect(h.deps.playSound.mock.calls).toEqual([['chime'], ['soft']]);
      expect(hook.result.current.alert).toBeNull();
    });

    it('a newly disabled type starts no alerts, and a card already showing goes when passed', async () => {
      const { h, hook, drive, change } = await start([
        at('s1', 800, 'speed'),
        at('s2', 2000, 'speed'),
        at('a1', 2100),
      ]);
      await drive(0, 400);
      expect(hook.result.current.alert?.camera.id).toBe('s1');

      await change({ alertTypes: ['alpr'] });
      await drive(450, 750);
      // Still on the card, counting down, with no second chime.
      expect(hook.result.current.alert?.camera.id).toBe('s1');
      expect(h.deps.playSound.mock.calls).toEqual([['chime']]);
      await drive(800, 900);
      expect(hook.result.current.alert).toBeNull();

      // The next speed camera is silent; the license plate camera after it is not.
      await drive(950, 1700);
      expect(h.said.map((line) => line.key)).toEqual(['camera:s1', 'camera:a1']);
      expect(hook.result.current.alert?.camera.id).toBe('a1');
    });
  });

  it('a camera can alert again after it was passed, and a far-away pass still dismisses', async () => {
    const h = harness();
    const camera = cam('c1', 400);
    const { result } = await renderHook(() => useCameraAlerts(h.index, settings, { deps: h.deps }));
    h.emit({ kind: 'approach', camera, distanceMeters: 400 });
    await act(async () => result.current.handleFix(fixAt(0)));
    const firstLine = h.said[0]!;
    // After a tunnel the pass arrives late, far beyond the camera.
    h.emit({ kind: 'passed', camera, distanceMeters: 700 });
    await act(async () => result.current.handleFix(fixAt(450)));
    expect(result.current.alert).toBeNull();
    expect(firstLine.isStale?.()).toBe(true);

    // Coming back toward it: a fresh alert, card and voice line.
    h.emit({ kind: 'approach', camera, distanceMeters: 350 });
    await act(async () => result.current.handleFix(fixAt(750)));
    expect(result.current.alert).toMatchObject({ camera, distanceMeters: 350 });
    expect(h.deps.playSound).toHaveBeenCalledTimes(2);
    expect(h.said).toHaveLength(2);
    expect(h.said[1]!.key).toBe(h.said[0]!.key);
    expect(textOf(h.said[1]!)).toBe('License plate camera ahead, a quarter mile');

    h.emit({ kind: 'passed', camera, distanceMeters: 30 });
    await act(async () => result.current.handleFix(fixAt(430)));
    expect(result.current.alert).toBeNull();
  });

  it('works with the real engine end to end', async () => {
    const real = harness();
    const index = new CameraIndex([cam('osm-n1', 600)]);
    const { createEngine: _fake, ...deps } = real.deps;
    const { result } = await renderHook(() => useCameraAlerts(index, settings, { deps }));
    await act(async () => result.current.handleFix(fixAt(0)));
    expect(result.current.alert).toBeNull();
    await act(async () => result.current.handleFix(fixAt(448)));
    expect(result.current.alert?.camera.id).toBe('osm-n1');
    expect(textOf(real.said[0]!)).toBe('License plate camera ahead, 500 feet');
    await act(async () => result.current.handleFix(fixAt(620)));
    await act(async () => result.current.handleFix(fixAt(640)));
    expect(result.current.alert).toBeNull();
  });

  it('new camera data mid-trip neither repeats the camera on the card nor misses new ones', async () => {
    const real = harness();
    const { createEngine: _fake, ...deps } = real.deps;
    const { result, rerender } = await renderHook(
      ({ index }: { index: CameraIndex }) => useCameraAlerts(index, settings, { deps }),
      { initialProps: { index: new CameraIndex([cam('c1', 600)]) } },
    );
    await act(async () => result.current.handleFix(fixAt(0)));
    await act(async () => result.current.handleFix(fixAt(200)));
    expect(result.current.alert?.camera.id).toBe('c1');
    expect(real.said.map((line) => line.key)).toEqual(['camera:c1']);

    // A background refresh swaps in a new index: the same camera ids, plus a new camera.
    await rerender({ index: new CameraIndex([cam('c1', 600), cam('c2', 1200)]) });
    await act(async () => result.current.handleFix(fixAt(250)));
    expect(result.current.alert?.camera.id).toBe('c1');
    expect(real.deps.playSound).toHaveBeenCalledTimes(1);
    expect(real.said).toHaveLength(1);

    // Passing it still dismisses the card, and the camera that is new to the data alerts.
    await act(async () => result.current.handleFix(fixAt(620)));
    await act(async () => result.current.handleFix(fixAt(640)));
    expect(result.current.alert).toBeNull();
    await act(async () => result.current.handleFix(fixAt(1050)));
    expect(result.current.alert?.camera.id).toBe('c2');
    expect(real.said.map((line) => line.key)).toEqual(['camera:c1', 'camera:c2']);
  });
});

describe('AlertCard', () => {
  it('shows the type and distance, announces once per camera, and dismisses on tap', async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    const onDismiss = jest.fn();
    const camera = cam('c1', 152);
    const view = await render(
      <AlertCard alert={{ camera, distanceMeters: 152 }} units="imperial" onDismiss={onDismiss} />,
    );
    expect(screen.getByTestId('alert-name')).toHaveTextContent('License plate camera ahead');
    expect(screen.getByTestId('alert-distance')).toHaveTextContent('500 ft');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('License plate camera ahead, 500 feet');

    await view.rerender(
      <AlertCard alert={{ camera, distanceMeters: 91 }} units="imperial" onDismiss={onDismiss} />,
    );
    expect(screen.getByTestId('alert-distance')).toHaveTextContent('300 ft');
    expect(announce).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('nearestCameraAhead', () => {
  const index = new CameraIndex([
    cam('behind', -300),
    cam('ahead-far', 900, 'speed'),
    cam('ahead-near', 400),
  ]);

  it('finds the closest camera ahead of the heading', () => {
    expect(nearestCameraAhead(index, { lat: 0, lon: 0 }, 90, ['alpr', 'speed'])?.camera.id).toBe(
      'ahead-near',
    );
    expect(nearestCameraAhead(index, { lat: 0, lon: 0 }, 270, ['alpr', 'speed'])?.camera.id).toBe(
      'behind',
    );
  });

  it('filters by type and needs a heading', () => {
    expect(nearestCameraAhead(index, { lat: 0, lon: 0 }, 90, ['speed'])?.camera.id).toBe(
      'ahead-far',
    );
    expect(nearestCameraAhead(index, { lat: 0, lon: 0 }, undefined, ['alpr'])).toBeNull();
    expect(nearestCameraAhead(index, { lat: 0, lon: 0 }, 0, ['alpr', 'speed'])).toBeNull();
  });
});

describe('routeCameraIds', () => {
  it('keeps cameras within 40 m of the route line and of the alert types', () => {
    const at = (
      id: string,
      east: number,
      north: number,
      type: Camera['type'] = 'alpr',
    ): Camera => ({
      id,
      lat: north * DEG_PER_METER,
      lon: east * DEG_PER_METER,
      type,
    });
    const index = new CameraIndex([
      at('on', 500, 10),
      at('edge', 800, 35),
      at('parallel', 600, 90),
      at('speed-on', 900, 5, 'speed'),
      // Faces across the road: kept here, the alert engine decides on direction.
      { ...at('sideways', 1200, 8), directions: [0] },
    ]);
    const route = eastRoute('r', 2000);
    expect([...routeCameraIds(route, index, ['alpr', 'speed', 'red_light'])].sort()).toEqual([
      'edge',
      'on',
      'sideways',
      'speed-on',
    ]);
    expect([...routeCameraIds(route, index, ['speed'])]).toEqual(['speed-on']);
  });
});

describe('createRouteAlertFilter', () => {
  const index = new CameraIndex([
    cam('on', 500),
    cam('speed-on', 900, 'speed'),
    { id: 'parallel', lat: 90 * DEG_PER_METER, lon: 600 * DEG_PER_METER, type: 'alpr' },
  ]);
  const route = eastRoute('r', 2000);
  const ids = (set: ReadonlySet<string> | null) => (set ? [...set].sort() : null);

  it('has the route’s cameras on the first call, of every type', () => {
    const filter = createRouteAlertFilter();
    // Every type: which types alert is the engine's business, and can change during the trip.
    expect(ids(filter({ route, offRoute: false }, index))).toEqual(['on', 'speed-on']);
  });

  it('lifts the filter off the route, in Drive mode and without camera data', () => {
    const filter = createRouteAlertFilter();
    expect(filter({ route, offRoute: true }, index)).toBeNull();
    expect(filter({ route: undefined, offRoute: false }, index)).toBeNull();
    expect(filter({ route, offRoute: false }, null)).toBeNull();
  });

  it('matches cameras once per route and camera index, not on every fix', () => {
    const filter = createRouteAlertFilter();
    const within = jest.spyOn(index, 'within');
    const first = filter({ route, offRoute: false }, index);
    const lookups = within.mock.calls.length;
    expect(lookups).toBeGreaterThan(0);
    expect(filter({ route, offRoute: false }, index)).toBe(first);
    // Off the route and back on the same route: still the same set.
    expect(filter({ route, offRoute: true }, index)).toBeNull();
    expect(filter({ route, offRoute: false }, index)).toBe(first);
    expect(within.mock.calls.length).toBe(lookups);
    within.mockRestore();
  });

  it('follows a reroute and new camera data', () => {
    const filter = createRouteAlertFilter();
    expect(ids(filter({ route, offRoute: false }, index))).toEqual(['on', 'speed-on']);
    const rerouted = eastRoute('north', 2000, 90 * DEG_PER_METER);
    expect(ids(filter({ route: rerouted, offRoute: false }, index))).toEqual(['parallel']);
    const updated = new CameraIndex([cam('new', 700)]);
    expect(ids(filter({ route, offRoute: false }, updated))).toEqual(['new']);
  });
});
