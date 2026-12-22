import {
  CameraIndex,
  HIGH_SPEED_ALERT_METERS,
  createAlertEngine,
  haversineMeters,
  type AlertEngine,
  type AlertEngineOptions,
  type Camera,
  type Fix,
  type Units,
} from '@sightroute/core';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isCallActive } from '../nav/callState';
import { isUsableFix } from '../nav/fix';
import type { SpeechLine } from '../nav/speechQueue';
import { cameraVoiceLine, voice } from '../nav/voice';
import type { SettingsData } from '../state/settings';
import { dismissCameraNotification, postCameraNotification } from './lockScreenAlerts';
import { playAlertSound, SOUND_DURATION_MS, type AlertSound } from './sounds';

export type AlertSettings = Pick<
  SettingsData,
  'alertTypes' | 'alertDistanceMeters' | 'alertSound' | 'alertVoice' | 'alertHaptics' | 'units'
> &
  Partial<Pick<SettingsData, 'alertNotifications'>>;

/** The camera shown on the alert card, with its live distance. */
export interface ActiveAlert {
  camera: Camera;
  distanceMeters: number;
}

/** Side effects, injectable for tests. */
export interface CameraAlertDeps {
  /** `index` is read on every fix, so new camera data reaches the same engine. */
  createEngine(index: () => CameraIndex, opts: AlertEngineOptions): AlertEngine;
  playSound(sound: AlertSound): void;
  say(line: SpeechLine): void;
  silence(): void;
  haptic(kind: 'warning' | 'light'): void;
  /**
   * Posts the alert as a local notification for the Lock Screen and Apple Watch. Does nothing
   * while the app is on screen. Returns whether one was posted.
   */
  notify(camera: Camera, distanceMeters: number, units: Units, sound: boolean): boolean;
  /** Takes a camera's notification away. */
  clearNotification(cameraId: string): void;
  /** A phone call is active: no chime, no voice, no notification sound. */
  isCallActive(): boolean;
  now(): number;
}

const defaultDeps: CameraAlertDeps = {
  createEngine: createAlertEngine,
  playSound: playAlertSound,
  say: (line) => voice.say(line),
  silence: () => voice.silence(),
  haptic: (kind) => {
    const done =
      kind === 'warning'
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
        : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    done.catch(() => undefined);
  },
  notify: postCameraNotification,
  clearNotification: dismissCameraNotification,
  isCallActive,
  now: Date.now,
};

export interface UseCameraAlertsOptions {
  /** In-trip mute: silences the chime and the voice. The card and vibration stay. */
  muted?: boolean;
  deps?: Partial<CameraAlertDeps>;
}

export interface CameraAlerts {
  /**
   * Feed every location fix here.
   *
   * `onlyCameraIds`, when set, limits which cameras can start an alert on this fix (route mode:
   * the cameras on the active route). The engine knows nothing about roads, so without it a
   * camera on a parallel street or an overpass can alert. Pass null or nothing in Drive mode and
   * while off the route.
   *
   * It comes with the fix, not through props or state, so it is never a render behind: the fix
   * that takes the driver off the route already has the filter lifted, and the first fix of a
   * trip is already filtered.
   *
   * The engine never sees a camera outside the set, so nothing is used up: when the set changes
   * or is lifted, such a camera alerts on that fix if it is ahead and in range. Cameras already
   * announced are not announced again.
   */
  handleFix(fix: Fix, onlyCameraIds?: ReadonlySet<string> | null): void;
  /** The nearest camera being alerted that the driver hasn't dismissed. */
  alert: ActiveAlert | null;
  /** Hides the card for the current camera. */
  dismiss(): void;
}

/** Read by the engine only between fixes with no data, which `handleFix` already skips. */
const NO_CAMERAS = new CameraIndex([]);

/** A voice line not started within this time of the alert is out of date and dropped. */
const VOICE_LINE_TTL_MS = 8000;
/** Gap between the end of the chime and the voice. */
const AFTER_CHIME_MS = 150;
/**
 * Failsafes for the card, on top of the engine's `passed` event: the card also goes when the
 * camera is this far beyond the alert distance, or the driver is clearly moving away from it.
 */
const FORGET_MARGIN_METERS = 100;
const MOVING_AWAY_METERS = 150;

interface Tracked {
  camera: Camera;
  distance: number;
  closest: number;
  dismissed: boolean;
}

function pickActive(tracked: Map<string, Tracked>): ActiveAlert | null {
  let best: Tracked | null = null;
  for (const t of tracked.values()) {
    if (t.dismissed) continue;
    if (!best || t.distance < best.distance) best = t;
  }
  return best ? { camera: best.camera, distanceMeters: best.distance } : null;
}

/**
 * On-device camera alerts: wraps core's alert engine and turns its events into a chime, a voice
 * line, a vibration and the alert card, according to the user's settings.
 *
 * - `approach`: chime, then "{Type} camera ahead, {distance}", plus a warning vibration.
 * - `reminder`: a soft chime and a light vibration.
 * - `passed`: the card goes away.
 *
 * During a phone call only the card and the vibration remain; the sounds are dropped, not delayed.
 *
 * Nothing here touches the network, and with `index` null (camera data not loaded) it does
 * nothing at all. New camera data during a trip (a background refresh) goes to the same engine,
 * so a camera already announced, or on the card, is not announced again.
 */
export function useCameraAlerts(
  index: CameraIndex | null,
  settings: AlertSettings,
  options: UseCameraAlertsOptions = {},
): CameraAlerts {
  const muted = options.muted ?? false;
  const deps = useMemo(() => ({ ...defaultDeps, ...options.deps }), [options.deps]);
  const createEngine = deps.createEngine;

  // The fix handler and the engine read the latest values without being recreated.
  const live = useRef({ index, settings, muted, deps });
  useEffect(() => {
    live.current = { index, settings, muted, deps };
  });
  /** The candidate set of the fix being handled. Written by `handleFix`, read by the engine. */
  const onlyForFix = useRef<ReadonlySet<string> | null>(null);

  // One engine for the trip, made once camera data is there. The camera index, the alert types,
  // the distance and the candidate set are read on every fix instead of being built in: a new
  // engine would forget what it has announced, and new camera data or a settings change in the
  // middle of a trip would announce the camera on the card again. Camera ids are stable across
  // datasets, so the engine's record still matches the new data.
  const hasIndex = index !== null;
  const engine = useMemo(
    () =>
      hasIndex
        ? createEngine(() => live.current.index ?? NO_CAMERAS, {
            types: () => live.current.settings.alertTypes,
            distanceMeters: () => live.current.settings.alertDistanceMeters,
            isCandidate: (camera) => {
              const only = onlyForFix.current;
              return !only || only.has(camera.id);
            },
          })
        : null,
    [hasIndex, createEngine],
  );

  const tracked = useRef(new Map<string, Tracked>());
  const [alert, setAlert] = useState<ActiveAlert | null>(null);
  /** Cameras with a notification out, so each is taken away once passed or at the trip's end. */
  const notified = useRef(new Set<string>());
  const clearNotified = useCallback((id: string) => {
    if (!notified.current.delete(id)) return;
    live.current.deps.clearNotification(id);
  }, []);
  useEffect(
    () => () => {
      for (const id of notified.current) live.current.deps.clearNotification(id);
      notified.current.clear();
    },
    [],
  );

  const publish = useCallback(() => {
    const next = pickActive(tracked.current);
    setAlert((prev) => {
      if (!next || !prev) return next === prev ? prev : next;
      const same =
        prev.camera.id === next.camera.id &&
        Math.round(prev.distanceMeters) === Math.round(next.distanceMeters);
      return same ? prev : next;
    });
  }, []);

  // A new engine starts with nothing tracked.
  useEffect(() => {
    tracked.current = new Map();
    publish();
  }, [engine, publish]);

  // Muting stops a line that is being spoken, not just future ones.
  useEffect(() => {
    if (muted) deps.silence();
  }, [muted, deps]);

  const handleFix = useCallback(
    (fix: Fix, onlyCameraIds?: ReadonlySet<string> | null) => {
      const { index: current, settings: s, muted: isMuted, deps: d } = live.current;
      if (!engine || !current || !isUsableFix(fix)) return;
      const map = tracked.current;
      onlyForFix.current = onlyCameraIds ?? null;
      const events = engine.update(fix);

      // Live distances for the card, and the failsafe dismissal.
      const forgetBeyond =
        Math.max(s.alertDistanceMeters, HIGH_SPEED_ALERT_METERS) + FORGET_MARGIN_METERS;
      for (const [id, t] of map) {
        t.distance = haversineMeters(fix, t.camera);
        t.closest = Math.min(t.closest, t.distance);
        if (t.distance > forgetBeyond || t.distance > t.closest + MOVING_AWAY_METERS) {
          map.delete(id);
          clearNotified(id);
        }
      }

      let approach: Camera | null = null;
      let reminder = false;
      for (const event of events) {
        if (event.kind === 'passed') {
          map.delete(event.camera.id);
          clearNotified(event.camera.id);
        } else if (event.kind === 'approach') {
          map.set(event.camera.id, {
            camera: event.camera,
            distance: event.distanceMeters,
            closest: event.distanceMeters,
            dismissed: false,
          });
          // Events arrive nearest first: the nearest new camera is the one announced.
          approach ??= event.camera;
        } else if (map.has(event.camera.id)) {
          reminder = true;
        }
      }

      const quiet = isMuted || d.isCallActive();
      if (approach) {
        const camera = approach;
        const sound = s.alertSound && !quiet;
        // The same one alert per camera, on the Lock Screen and the watch (only with the app in
        // the background). It sounds as the chime would: not with Sound off, the trip muted or a
        // phone call.
        let posted = false;
        if (s.alertNotifications) {
          const t = map.get(camera.id);
          posted = d.notify(camera, t?.distance ?? 0, s.units, sound);
          notified.current.add(camera.id);
        }
        // A posted notification already makes its sound: the chime would play over it. The voice
        // is the alert itself, not a second sound, so it still speaks, after either one.
        if (sound && !posted) d.playSound('chime');
        if (s.alertVoice && !quiet) {
          const now = d.now();
          d.say({
            priority: 'camera',
            key: `camera:${camera.id}`,
            notBefore: sound ? now + SOUND_DURATION_MS.chime + AFTER_CHIME_MS : undefined,
            expiresAt: now + VOICE_LINE_TTL_MS,
            // Passed or forgotten before its turn came: say nothing.
            isStale: () => !tracked.current.has(camera.id),
            // Built when spoken, so the distance is the current one.
            text: () => {
              const t = tracked.current.get(camera.id);
              return t
                ? cameraVoiceLine(camera.type, t.distance, live.current.settings.units)
                : null;
            },
          });
        }
        if (s.alertHaptics) d.haptic('warning');
      } else if (reminder) {
        if (s.alertSound && !quiet) d.playSound('soft');
        if (s.alertHaptics) d.haptic('light');
      }

      publish();
    },
    [engine, publish, clearNotified],
  );

  const dismiss = useCallback(() => {
    const current = pickActive(tracked.current);
    if (!current) return;
    const t = tracked.current.get(current.camera.id);
    if (t) t.dismissed = true;
    publish();
  }, [publish]);

  return { handleFix, alert, dismiss };
}
