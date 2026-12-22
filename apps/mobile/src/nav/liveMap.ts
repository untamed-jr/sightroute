import type { LatLng } from '@sightroute/core';

import type { FrameClock } from './frameClock';
import { createMotion, stepMotion, withInput, type MotionInput, type MotionState } from './motion';

export interface LivePadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** How the map follows the car. */
export interface LiveCamera {
  zoom: number;
  pitch: number;
  padding: LivePadding;
  /** Keep north up instead of the way the car is heading. */
  northUp?: boolean;
}

/** One camera position, as MapLibre's `setStop` takes it. */
export interface LiveCameraStop {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
  padding: LivePadding;
  duration: number;
  easing: 'linear' | 'ease';
}

export interface LivePuck {
  position?: LatLng;
  heading?: number;
}

export interface LiveMap {
  /** A new fix, route or off-route state. */
  setInput(input: MotionInput): void;
  /** How the map follows the car; null while the driver looks around. */
  setCamera(camera: LiveCamera | null): void;
  /** False while nobody can see the map: nothing is animated. */
  setActive(active: boolean): void;
  setReduceMotion(reduceMotion: boolean): void;
  /** Each draws one part of the map from every frame, starting with the current one. */
  onPuck(draw: (puck: LivePuck) => void): () => void;
  onLine(draw: (state: MotionState) => void): () => void;
  onCameraStop(draw: (stop: LiveCameraStop) => void): () => void;
  /** The marker as last drawn. */
  state(): MotionState;
  dispose(): void;
}

export interface LiveMapDeps {
  clock: FrameClock;
  now(): number;
}

/** At most this many frames a second, on displays that can do more. */
const MAX_FPS = 60;
/** Starting to follow (the first fix, recenter): the map glides to the car in this time. */
export const FOLLOW_EASE_MS = 700;
/** With no frames to draw on, the map glides from fix to fix in this time. */
const FIX_GLIDE_MS = 1000;
/** A clock that has given no frame for this long isn't running. */
const STALLED_MS = 500;
const ZOOM_SECONDS = 0.4;
const SETTLED_ZOOM = 0.002;

function samePadding(a: LivePadding, b: LivePadding): boolean {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

/**
 * Animates a trip map between fixes: works out where the car is for each frame (`motion.ts`) and
 * hands it to the marker, the route line and the camera together, so they move in step. It is not
 * React state: a frame re-renders nothing.
 *
 * The clock runs only while something moves and the map can be seen: at a light, or once parked,
 * it stops until the next fix that moves the car.
 */
export function createLiveMap({ clock, now }: LiveMapDeps): LiveMap {
  let motion = createMotion(now());
  let camera: LiveCamera | null = null;
  let zoom: number | undefined;
  /** Until then the map is gliding to the car by itself. */
  let easingUntil = 0;
  let easeNeeded = false;
  /** Whether the camera is already with the car, so a glide has to keep pace with it. */
  let withCar = false;
  let active = true;
  let reduceMotion = false;
  let stopClock: (() => void) | null = null;
  let lastFrame = Number.NEGATIVE_INFINITY;
  /** When the clock was started, or last gave a frame. */
  let clockSeen = 0;

  const pucks = new Set<(puck: LivePuck) => void>();
  const lines = new Set<(state: MotionState) => void>();
  const cameras = new Set<(stop: LiveCameraStop) => void>();

  const puck = (): LivePuck => ({ position: motion.position, heading: motion.heading });

  const stopFor = (from: MotionState, at: number, duration: number): LiveCameraStop | null => {
    if (!camera || !from.position) return null;
    return {
      center: [from.position.lon, from.position.lat],
      zoom: at,
      bearing: camera.northUp ? 0 : (from.heading ?? 0),
      pitch: camera.pitch,
      padding: camera.padding,
      duration,
      easing: duration > 0 && !withCar ? 'ease' : 'linear',
    };
  };

  /** Moves the camera for this frame. Returns whether it still has somewhere to go. */
  const moveCamera = (t: number, dt: number): boolean => {
    if (!camera || !motion.position) return false;
    if (easeNeeded && cameras.size > 0) {
      easeNeeded = false;
      zoom = camera.zoom;
      const duration = reduceMotion ? 0 : FOLLOW_EASE_MS;
      easingUntil = t + duration;
      // Glide to where the car will be by then, so following carries straight on from there.
      const then = stepMotion(motion, easingUntil, { reduceMotion });
      const stop = stopFor(then, zoom, duration);
      if (stop) for (const draw of [...cameras]) draw(stop);
      withCar = true;
      return duration > 0;
    }
    if (t < easingUntil) return true;
    const from = zoom ?? camera.zoom;
    zoom = from + (camera.zoom - from) * (1 - Math.exp(-dt / ZOOM_SECONDS));
    if (Math.abs(camera.zoom - zoom) < SETTLED_ZOOM) zoom = camera.zoom;
    const stop = stopFor(motion, zoom, 0);
    if (stop) for (const draw of [...cameras]) draw(stop);
    return zoom !== camera.zoom;
  };

  const halt = (): void => {
    const stop = stopClock;
    stopClock = null;
    stop?.();
  };

  const drawMarker = (): void => {
    for (const draw of [...pucks]) draw(puck());
    for (const draw of [...lines]) draw(motion);
  };

  /**
   * The clock should be running but gives no frames (a display that is off, CarPlay's clock
   * missing): draw this fix by itself, so the map falls back to one step per fix, never to none.
   */
  const drawFix = (): void => {
    const t = now();
    motion = stepMotion(motion, t, { reduceMotion });
    drawMarker();
    if (!camera) return;
    zoom = camera.zoom;
    easeNeeded = false;
    withCar = true;
    const stop = stopFor(motion, zoom, FIX_GLIDE_MS);
    if (stop) for (const draw of [...cameras]) draw(stop);
  };

  const frame = (): void => {
    const t = now();
    clockSeen = t;
    if (t - lastFrame < 1000 / MAX_FPS - 3) return;
    const dt = Number.isFinite(lastFrame) ? Math.min(1, (t - lastFrame) / 1000) : 0;
    lastFrame = t;
    motion = stepMotion(motion, t, { reduceMotion });
    drawMarker();
    const cameraMoving = moveCamera(t, dt);
    if (motion.settled && !cameraMoving) halt();
  };

  /** Starts the clock if it isn't running; the first frame is drawn on its first tick. */
  const wake = (): void => {
    if (!active || stopClock) return;
    // The time since the last frame was spent standing still.
    lastFrame = now() - 1000 / MAX_FPS;
    clockSeen = now();
    stopClock = clock(frame);
  };

  return {
    setInput(input) {
      const first = motion.position === undefined;
      const track = motion.track;
      motion = withInput(motion, input, now());
      if (first && motion.position) easeNeeded = true;
      if (!active) return;
      if (first || motion.track !== track) {
        // A new line or the first position: shown at once, not a frame later.
        drawMarker();
      }
      if (stopClock && now() - clockSeen > STALLED_MS) drawFix();
      else if (!motion.settled) wake();
    },
    setCamera(next) {
      const before = camera;
      camera = next;
      if (!next) {
        withCar = false;
        return;
      }
      if (
        !before ||
        before.pitch !== next.pitch ||
        before.northUp !== next.northUp ||
        !samePadding(before.padding, next.padding)
      ) {
        easeNeeded = true;
      }
      if (easeNeeded || before?.zoom !== next.zoom) wake();
    },
    setActive(next) {
      if (active === next) return;
      active = next;
      if (next) wake();
      else halt();
    },
    setReduceMotion(next) {
      reduceMotion = next;
    },
    onPuck(draw) {
      pucks.add(draw);
      draw(puck());
      return () => pucks.delete(draw);
    },
    onLine(draw) {
      lines.add(draw);
      draw(motion);
      return () => lines.delete(draw);
    },
    onCameraStop(draw) {
      cameras.add(draw);
      if (camera && motion.position) {
        easeNeeded = true;
        wake();
      }
      return () => cameras.delete(draw);
    },
    state: () => motion,
    dispose() {
      halt();
      pucks.clear();
      lines.clear();
      cameras.clear();
    },
  };
}
