import {
  Camera,
  Map,
  type CameraProps,
  type CameraRef,
  type MapRef,
  type ViewState,
} from '@maplibre/maplibre-react-native';
import type { BBox } from '@sightroute/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useCameraIndex } from '../data/useCameraIndex';
import { mapStrings } from '../i18n/map';
import { CameraLayer } from '../map/CameraLayer';
import { bboxFromBounds, needsRefeed, selectViewport } from '../map/cameraFeatures';
import { PuckLayer } from '../map/PuckLayer';
import { RouteLayer } from '../map/RouteLayer';
import { StopsLayer } from '../map/StopsLayer';
import { MAP_STYLES } from '../map/styles';
import { useTripHub } from '../nav/tripHub';
import { useFollowZoom } from '../nav/useFollowZoom';
import { useNearbyCameras } from '../nav/useNearbyCameras';
import { boundsOf } from '../routing/RoutePreviewMap';
import { useSettings } from '../state/settings';
import { useReduceMotion } from '../theme/useReduceMotion';
import { pannedCenter } from './mapMoves';
import { useCarLocation } from './useCarLocation';
import { MAX_ZOOM_OFFSET, useCarPlayUi } from './uiStore';

/** The contiguous United States, shown until the first position arrives (or without location). */
const US_CENTER: [number, number] = [-98.5, 39.5];
const US_ZOOM = 3;

const TRIP_PITCH = 50;
/** The car's display is further away than the phone: a little wider than the phone's zoom. */
const CAR_ZOOM_SHIFT = -0.5;
const BROWSE_ZOOM = 14.5;
/** Room between the routes of a preview and CarPlay's panels. */
const PREVIEW_MARGIN = 24;
const MOVE_MS = 300;

/**
 * The map CarPlay shows under its templates. A map and nothing else: no buttons, banners or
 * cards (CarPlay draws those itself, and Apple allows only a map in this window). The one line
 * of text is the map data credit, which the map's license requires.
 *
 * It draws what the phone's maps draw, with the same style and layers: cameras around the car,
 * the routes of a trip preview, and the route and position of a running trip. It cannot be
 * touched; zoom, pan and recenter arrive from CarPlay's buttons through the CarPlay UI store.
 */
export function CarPlayMap() {
  const scheme = useCarPlayUi((s) => s.scheme);
  const layout = useCarPlayUi((s) => s.layout);
  const following = useCarPlayUi((s) => s.following);
  const zoomOffset = useCarPlayUi((s) => s.zoomOffset);
  const preview = useCarPlayUi((s) => s.preview);
  const move = useCarPlayUi((s) => s.move);
  const connected = useCarPlayUi((s) => s.connected);
  const locationAccess = useCarPlayUi((s) => s.locationAccess);
  const place = useCarPlayUi((s) => s.place);
  const mapCameraTypes = useSettings((s) => s.mapCameraTypes);
  const { index } = useCameraIndex();

  const view = useTripHub((s) => s.view);
  const nav = view?.nav;
  const tripRunning = nav !== undefined && (nav.status === 'starting' || nav.status === 'active');
  // A running trip brings its own fixes; otherwise watch the position while the car is connected.
  const idle = useCarLocation(connected && !tripRunning, locationAccess);

  const position = tripRunning ? (nav.progress?.snapped ?? nav.fix) : idle.position;
  const heading = tripRunning ? nav.heading : undefined;
  const speedMps = tripRunning ? nav.fix?.speed : undefined;
  const route = tripRunning ? nav.route : undefined;
  // A trip started on the phone can have stops; the car draws the ones still ahead.
  const stops = tripRunning && view?.mode === 'route' ? nav.stops : undefined;
  const maneuverIndex = nav?.progress?.maneuverIndex ?? -1;
  const maneuver = route && maneuverIndex >= 0 ? route.maneuvers[maneuverIndex] : undefined;
  const puckStyle = useSettings((s) => s.puckStyle);
  const reduceMotion = useReduceMotion();
  // The phone's follow zoom: wider at speed, closer as a turn comes up.
  const tripZoom =
    useFollowZoom({
      speedMps,
      maneuverType: maneuver?.type,
      distanceToManeuverMeters: tripRunning ? nav.progress?.distanceToManeuverMeters : undefined,
      reduceMotion,
    }) + CAR_ZOOM_SHIFT;

  const nearby = useNearbyCameras(index, position, mapCameraTypes);

  // Without a position (location is off, or no fix yet) there is no "around the car": show the
  // cameras of whatever the map shows, counted per area when zoomed out, as the phone's map does.
  const unplaced = !tripRunning && !position;
  const [visible, setVisible] = useState<{ bbox: BBox; zoom: number } | null>(null);
  const inView = useMemo(
    () =>
      unplaced && index && visible
        ? selectViewport(index, visible.bbox, visible.zoom, mapCameraTypes)
        : null,
    [unplaced, index, visible, mapCameraTypes],
  );
  const center = position ?? (unplaced ? (place ?? undefined) : undefined);
  const overview = unplaced && !place;
  useEffect(() => useCarPlayUi.getState().setOverview(overview), [overview]);

  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const viewState = useRef<ViewState | null>(null);

  const safe = layout?.safeArea;
  const padding = useMemo(
    () => ({
      top: safe?.top ?? 0,
      right: safe?.right ?? 0,
      bottom: safe?.bottom ?? 0,
      left: safe?.left ?? 0,
    }),
    [safe?.top, safe?.right, safe?.bottom, safe?.left],
  );

  // A pan asked for from the car's pan buttons or by dragging.
  const size = layout?.size;
  useEffect(() => {
    const current = viewState.current;
    if (!move || !current || !size) return;
    cameraRef.current?.easeTo({
      center: pannedCenter(current, move, size),
      bearing: 0,
      pitch: 0,
      duration: move.kind === 'step' ? MOVE_MS : 0,
    });
    // Only a new move pans: the size is read, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [move]);

  // The zoom buttons while the driver is looking around (while following, zoom is a prop below).
  const lastZoomOffset = useRef(zoomOffset);
  useEffect(() => {
    const delta = zoomOffset - lastZoomOffset.current;
    lastZoomOffset.current = zoomOffset;
    const current = viewState.current;
    if (delta === 0 || following || !current) return;
    cameraRef.current?.easeTo({
      center: current.center,
      zoom: current.zoom + delta,
      duration: MOVE_MS,
    });
  }, [zoomOffset, following]);

  const previewRoutes = preview?.routes;
  const previewDestination = preview?.destination;
  const cameraStop = useMemo<CameraProps>(() => {
    if (previewRoutes && previewDestination) {
      return {
        bounds: boundsOf(previewRoutes, previewDestination),
        padding: {
          top: padding.top + PREVIEW_MARGIN,
          right: padding.right + PREVIEW_MARGIN,
          bottom: padding.bottom + PREVIEW_MARGIN,
          left: padding.left + PREVIEW_MARGIN,
        },
        bearing: 0,
        pitch: 0,
        duration: 600,
        easing: 'ease',
      };
    }
    if (!following) return {};
    if (overview) {
      return {
        center: US_CENTER,
        bearing: 0,
        pitch: 0,
        zoom: US_ZOOM + zoomOffset,
        duration: MOVE_MS,
      };
    }
    if (!center) return {};
    const lngLat: [number, number] = [center.lon, center.lat];
    if (tripRunning) {
      return {
        center: lngLat,
        bearing: heading ?? 0,
        pitch: TRIP_PITCH,
        zoom: tripZoom + zoomOffset,
        padding,
        // Fixes arrive about once a second: glide from one to the next.
        duration: 1000,
        easing: 'linear',
      };
    }
    return {
      center: lngLat,
      bearing: 0,
      pitch: 0,
      // An offset from the overview can still be larger, until it is reset.
      zoom: BROWSE_ZOOM + Math.min(zoomOffset, MAX_ZOOM_OFFSET),
      padding,
      duration: 1000,
      easing: 'linear',
    };
  }, [
    previewRoutes,
    previewDestination,
    following,
    overview,
    center,
    tripRunning,
    tripZoom,
    heading,
    zoomOffset,
    padding,
  ]);

  const routes = useMemo(
    () => previewRoutes ?? (route && route.shape.length > 1 ? [route] : []),
    [previewRoutes, route],
  );
  const selectedId = preview ? preview.selectedId : route?.id;

  const onViewState = (state: ViewState) => {
    viewState.current = state;
    if (!unplaced) return;
    const bbox = bboxFromBounds(state.bounds);
    // As on the phone's map: select again only when the view leaves the area already selected.
    if (!inView || needsRefeed(inView, bbox, state.zoom)) setVisible({ bbox, zoom: state.zoom });
  };

  const showsRoutes = routes.length > 0;
  return (
    <View style={styles.fill} pointerEvents="none">
      <Map
        ref={mapRef}
        style={styles.fill}
        mapStyle={MAP_STYLES[scheme]}
        compass={false}
        logo={false}
        scaleBar={false}
        attribution={false}
        onDidFinishLoadingMap={() => {
          mapRef.current
            ?.getViewState()
            .then(onViewState)
            .catch(() => undefined);
        }}
        onRegionDidChange={(e) => onViewState(e.nativeEvent)}
        testID="carplay-map"
      >
        <Camera
          ref={cameraRef}
          initialViewState={{ center: US_CENTER, zoom: US_ZOOM }}
          {...cameraStop}
        />

        {showsRoutes ? <RouteLayer routes={routes} selectedId={selectedId} /> : null}

        {stops && stops.length > 0 ? (
          <StopsLayer id="carplay-stops" stops={stops} firstNumber={nav!.stopsReached + 1} />
        ) : null}

        <CameraLayer
          id="carplay-cameras"
          cameras={inView?.cameras ?? nearby}
          aggregates={inView?.aggregates}
          visibleTypes={mapCameraTypes}
          highlightedId={view?.alert?.camera.id}
        />

        <PuckLayer id="carplay-puck" position={position} heading={heading} puckStyle={puckStyle} />
      </Map>

      <Text
        style={[
          styles.credit,
          {
            left: padding.left + 6,
            bottom: padding.bottom + 4,
            color: scheme === 'dark' ? '#C9D1D9' : '#3A4452',
          },
        ]}
        numberOfLines={1}
        testID="carplay-map-credit"
      >
        {showsRoutes
          ? `${mapStrings.attribution} · ${mapStrings.poweredBy}`
          : mapStrings.attribution}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  credit: { position: 'absolute', fontSize: 9 },
});
