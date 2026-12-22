import type {
  Camera as TrafficCamera,
  CameraType,
  Fix,
  LatLng,
  ManeuverType,
  Route,
  RouteProgress,
} from '@sightroute/core';
import {
  Camera,
  Map,
  type LngLatBounds,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { memo, useCallback, useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type NativeSyntheticEvent } from 'react-native';

import { CameraLayer } from '../map/CameraLayer';
import { Attribution } from '../map/overlays';
import { LivePuckLayer } from '../map/PuckLayer';
import { StopsLayer } from '../map/StopsLayer';
import { MAP_STYLES } from '../map/styles';
import { TripLine } from '../map/TripLine';
import { useSettings } from '../state/settings';
import type { ColorScheme } from '../theme/tokens';
import { useReduceMotion } from '../theme/useReduceMotion';
import { useFollowZoom } from './useFollowZoom';
import { useLiveMap } from './useLiveMap';

/** The contiguous United States, shown until the first fix arrives. */
const US_BOUNDS: LngLatBounds = [-124.8, 24.5, -66.9, 49.4];

const FOLLOW_PITCH = 50;

export interface NavMapProps {
  scheme: ColorScheme;
  /** The route line, if navigating. */
  route?: Route;
  /** The last usable fix, and where it is on the route. The driver is drawn moving between fixes. */
  fix?: Fix;
  progress?: RouteProgress;
  /** Off the route the driver is drawn where the fix is, and the route line stays as it is. */
  offRoute?: boolean;
  /** Last known course over ground, degrees from north. The map turns so the way ahead is up. */
  heading?: number;
  /** The upcoming maneuver: the map zooms in as a turn comes up. */
  maneuverType?: ManeuverType;
  /** Cameras to draw (already filtered to the types and area of interest). */
  cameras: readonly TrafficCamera[];
  /** The camera being alerted, drawn larger. */
  highlightedCameraId?: string;
  /** True: the map follows the driver, course-up and tilted. False: the user is looking around. */
  following: boolean;
  /** The user moved the map by hand. */
  onUserPan: () => void;
  /** Space covered by the banner and trip bar, so the driver sits in the visible part. */
  padding?: { top?: number; bottom?: number };
  /**
   * Room for the map credit, in points from the map's left and right edges: clear of the safe
   * area on the left and of floating buttons on the right. Default 8 on both sides.
   */
  attributionInsets?: { left: number; right: number };
  /** Also credit openrouteservice, which plans a reroute when Geoapify is busy. */
  creditBackupRouting?: boolean;
  /** How far the phone's text size may grow the credits; without it, no limit. */
  creditsMaxScale?: number;
  /**
   * Drawn just above the credits, at the left (the speed limit sign). It shares a column with
   * them, so it moves up however many lines they take and never covers them. Not touchable.
   */
  aboveCredits?: ReactNode;
  /** Camera types to show; defaults to the types of `cameras`. */
  visibleTypes?: readonly CameraType[];
  /** The trip's stops still ahead, in order, drawn numbered from `firstStopNumber`. */
  stops?: readonly LatLng[];
  firstStopNumber?: number;
}

const NO_TYPES: readonly CameraType[] = [];
const NO_STOPS: readonly LatLng[] = [];
const DEFAULT_ATTRIBUTION_INSETS = { left: 8, right: 8 };

function routeBounds(route: Route): LngLatBounds | undefined {
  if (route.shape.length === 0) return undefined;
  let west = 180;
  let south = 90;
  let east = -180;
  let north = -90;
  for (const p of route.shape) {
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  return [west, south, east, north];
}

/**
 * The trip map: follows the driver course-up with a tilted camera, and draws the route line,
 * nearby cameras and the driver's position. It is driven from the trip's own fixes, so the map
 * never starts a second location stream; `useLiveMap` moves the driver, the start of the route
 * line and the camera together between fixes.
 */
export const NavMap = memo(function NavMap({
  scheme,
  route,
  fix,
  progress,
  offRoute,
  heading,
  maneuverType,
  cameras,
  highlightedCameraId,
  following,
  onUserPan,
  padding,
  attributionInsets = DEFAULT_ATTRIBUTION_INSETS,
  creditBackupRouting = false,
  creditsMaxScale,
  aboveCredits,
  visibleTypes,
  stops,
  firstStopNumber,
}: NavMapProps) {
  // NavMap re-renders on every fix: keep the layer inputs stable between fixes.
  const cameraTypes = useMemo(
    () =>
      visibleTypes ?? (cameras.length > 0 ? [...new Set(cameras.map((c) => c.type))] : NO_TYPES),
    [visibleTypes, cameras],
  );

  const puckStyle = useSettings((st) => st.puckStyle);
  const reduceMotion = useReduceMotion();
  // Wider at speed, closer in town and closer still as a turn comes up.
  const zoom = useFollowZoom({
    speedMps: fix?.speed,
    maneuverType,
    distanceToManeuverMeters: progress?.distanceToManeuverMeters,
    reduceMotion,
  });
  const live = useLiveMap({
    fix,
    route,
    progress,
    offRoute,
    heading,
    camera: following
      ? {
          zoom,
          pitch: FOLLOW_PITCH,
          padding: { top: padding?.top ?? 0, bottom: padding?.bottom ?? 0, left: 0, right: 0 },
        }
      : null,
  });
  const { releaseCamera } = live;

  const initialViewState = useMemo(() => {
    const bounds = route ? routeBounds(route) : undefined;
    return { bounds: bounds ?? US_BOUNDS, padding: { top: 80, right: 40, bottom: 80, left: 40 } };
    // Only the first route matters: this is the view before the first fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRegionChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      if (!event.nativeEvent.userInteraction) return;
      // At once: the next frame would pull the map from under the finger.
      releaseCamera();
      onUserPan();
    },
    [onUserPan, releaseCamera],
  );

  return (
    <View style={styles.fill}>
      <Map
        style={styles.fill}
        mapStyle={MAP_STYLES[scheme]}
        compass={false}
        logo={false}
        scaleBar={false}
        attribution={false}
        onRegionWillChange={handleRegionChange}
        testID="nav-map"
      >
        <Camera ref={live.cameraRef} initialViewState={initialViewState} />

        {/* In drawing order, and all always mounted: MapLibre puts a layer added later on top. */}
        <TripLine
          id="trip-line"
          track={live.track}
          fromChunk={live.fromChunk}
          nearRef={live.nearLineRef}
        />

        <StopsLayer id="trip-stops" stops={stops ?? NO_STOPS} firstNumber={firstStopNumber} />

        <CameraLayer
          id="trip-cameras"
          cameras={cameras}
          visibleTypes={cameraTypes}
          highlightedId={highlightedCameraId}
        />

        <LivePuckLayer
          id="trip-puck"
          hasHeading={heading !== undefined}
          puckStyle={puckStyle}
          sourceRef={live.puckRef}
        />
      </Map>

      {/* Map data and tiles credit, above the trip bar, with the speed limit sign on top. */}
      <View
        pointerEvents="box-none"
        style={[
          styles.attribution,
          {
            left: attributionInsets.left,
            right: attributionInsets.right,
            bottom: (padding?.bottom ?? 0) + 8,
          },
        ]}
        testID="credits-column"
      >
        {aboveCredits ? (
          <View pointerEvents="none" style={styles.aboveCredits} testID="above-credits">
            {aboveCredits}
          </View>
        ) : null}
        <Attribution
          routing
          backupRouting={creditBackupRouting}
          maxFontSizeMultiplier={creditsMaxScale}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  attribution: { position: 'absolute', gap: 8 },
  aboveCredits: { alignSelf: 'flex-start' },
});
