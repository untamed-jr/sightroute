import type { CameraRef, GeoJSONSourceRef } from '@maplibre/maplibre-react-native';
import { snapToRoute, type Fix, type Route, type RouteProgress } from '@sightroute/core';
import { useCallback, useEffect, useMemo, useState, type RefCallback } from 'react';
import { AppState } from 'react-native';

import { puckData } from '../map/PuckLayer';
import { useReduceMotion } from '../theme/useReduceMotion';
import { displayFrameClock, type FrameClock } from './frameClock';
import { createLiveMap, type LiveCamera } from './liveMap';
import { chunkAt, nearLine, trackOf, type RouteTrack } from './routeTrack';

export interface LiveMapInput {
  fix?: Fix;
  route?: Route;
  progress?: RouteProgress;
  offRoute?: boolean;
  heading?: number;
  /** How the map follows the car; null while the driver looks around. */
  camera: LiveCamera | null;
  /** False while the map isn't on a display (CarPlay disconnected). */
  visible?: boolean;
  /**
   * Also stop while the app is in the background. Not for CarPlay: with the phone locked iOS may
   * say so while the car shows the map, and CarPlay's clock knows for itself.
   */
  pauseInBackground?: boolean;
  clock?: FrameClock;
}

export interface LiveMapRefs {
  cameraRef: RefCallback<CameraRef>;
  puckRef: RefCallback<GeoJSONSourceRef>;
  nearLineRef: RefCallback<GeoJSONSourceRef>;
  track: RouteTrack | null;
  /** The first chunk of the route line drawn whole (`TripLine`). */
  fromChunk: number;
  /** Lets go of the camera at once, ahead of the render that says so. */
  releaseCamera(): void;
}

/** More chunks than any route has: nothing is drawn until the car's place on the line is known. */
const NO_CHUNKS = 1_000_000;

/**
 * Sets a source's data without a render. `getAnimatableRef` is the library's own handle to the
 * native view; `setNativeProps` hands it the same `data` string a render would.
 */
function setSourceData(source: GeoJSONSourceRef, data: GeoJSON.GeoJSON): void {
  source.getAnimatableRef()?.setNativeProps({ data: JSON.stringify(data) });
}

/** Whether the app is on screen anywhere. In the background nothing is drawn. */
function useAppVisible(): boolean {
  const [visible, setVisible] = useState(() => AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (s) => setVisible(s !== 'background'));
    return () => subscription.remove();
  }, []);
  return visible;
}

/**
 * Connects a trip map's marker, route line and camera to a `LiveMap`, and feeds it the trip's
 * fixes. Renders once per fix, as before, and once per chunk of the route.
 */
export function useLiveMap({
  fix,
  route,
  progress,
  offRoute = false,
  heading,
  camera,
  visible = true,
  pauseInBackground = true,
  clock = displayFrameClock,
}: LiveMapInput): LiveMapRefs {
  const [live] = useState(() => createLiveMap({ clock, now: Date.now }));
  const reduceMotion = useReduceMotion();
  const appVisible = useAppVisible();
  const track = useMemo(() => trackOf(route?.shape), [route?.shape]);
  const [chunk, setChunk] = useState<{ track: RouteTrack | null; from: number }>({
    track: null,
    from: NO_CHUNKS,
  });

  const cameraRef = useCallback<RefCallback<CameraRef>>(
    (ref) => {
      if (!ref) return undefined;
      return live.onCameraStop((stop) => {
        try {
          ref.setStop(stop).catch(() => undefined);
        } catch {
          // The map isn't ready yet: the next frame tries again.
        }
      });
    },
    [live],
  );
  const puckRef = useCallback<RefCallback<GeoJSONSourceRef>>(
    (ref) => {
      if (!ref) return undefined;
      return live.onPuck(({ position, heading: h }) => setSourceData(ref, puckData(position, h)));
    },
    [live],
  );
  const nearLineRef = useCallback<RefCallback<GeoJSONSourceRef>>(
    (ref) => {
      if (!ref) return undefined;
      let drawn: { track: RouteTrack | null; from: number } | undefined;
      return live.onLine((state) => {
        // Off route, or standing: the line stays as it is.
        if (drawn && drawn.track === state.track && drawn.from === state.lineFrom) return;
        drawn = { track: state.track, from: state.lineFrom };
        const coordinates = state.track ? nearLine(state.track, state.lineFrom) : [];
        setSourceData(ref, {
          type: 'FeatureCollection',
          features:
            coordinates.length > 1
              ? [
                  {
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'LineString', coordinates },
                  },
                ]
              : [],
        });
      });
    },
    [live],
  );

  useEffect(
    () =>
      live.onLine((state) => {
        const from = chunkAt(state.lineFrom) + 1;
        setChunk((c) =>
          c.track === state.track && c.from === from ? c : { track: state.track, from },
        );
      }),
    [live],
  );

  useEffect(() => live.setReduceMotion(reduceMotion), [live, reduceMotion]);

  const active = visible && (appVisible || !pauseInBackground);
  useEffect(() => live.setActive(active), [live, active]);

  // Right after a reroute there is a new line and no fix on it yet: match the last one.
  const along = useMemo(() => {
    if (!route || !track) return undefined;
    if (progress) return progress.distanceAlongMeters;
    return fix ? snapToRoute(route, fix, 0).distanceAlongMeters : undefined;
  }, [route, track, progress, fix]);
  useEffect(() => {
    live.setInput({ fix, track, along, offRoute, heading });
  }, [live, fix, track, along, offRoute, heading]);

  const { zoom, pitch, northUp } = camera ?? {};
  const { top, right, bottom, left } = camera?.padding ?? {};
  useEffect(() => {
    live.setCamera(
      zoom === undefined || pitch === undefined
        ? null
        : {
            zoom,
            pitch,
            northUp,
            // The native side takes whole points.
            padding: {
              top: Math.round(top ?? 0),
              right: Math.round(right ?? 0),
              bottom: Math.round(bottom ?? 0),
              left: Math.round(left ?? 0),
            },
          },
    );
  }, [live, zoom, pitch, northUp, top, right, bottom, left]);

  useEffect(() => () => live.dispose(), [live]);

  const releaseCamera = useCallback(() => live.setCamera(null), [live]);

  return {
    cameraRef,
    puckRef,
    nearLineRef,
    track,
    fromChunk: chunk.track === track ? chunk.from : NO_CHUNKS,
    releaseCamera,
  };
}
