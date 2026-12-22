import type {
  Camera as TrafficCamera,
  CameraType,
  LatLng,
  ManeuverType,
  Route,
} from '@sightroute/core';
import {
  Camera,
  Map,
  type LngLat,
  type LngLatBounds,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { memo, useCallback, useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type NativeSyntheticEvent } from 'react-native';

import { CameraLayer } from '../map/CameraLayer';
import { Attribution } from '../map/overlays';
import { RouteLayer } from '../map/RouteLayer';
import { PuckLayer } from '../map/PuckLayer';
import { StopsLayer } from '../map/StopsLayer';
import { MAP_STYLES } from '../map/styles';
import { useSettings } from '../state/settings';
import type { ColorScheme } from '../theme/tokens';
import { useReduceMotion } from '../theme/useReduceMotion';
import { useFollowZoom } from './useFollowZoom';

/** The contiguous United States, shown until the first fix arrives. */
const US_BOUNDS: LngLatBounds = [-124.8, 24.5, -66.9, 49.4];

const FOLLOW_PITCH = 50;

export interface NavMapProps {
  scheme: ColorScheme;
  /** The route line, if navigating. */
  route?: Route;
  /** Where to draw the driver: the position snapped to the route, or the raw fix. */
  position?: LatLng;
  /** Course over ground, degrees from north. The map turns so this points up. */
  heading?: number;
  speedMps?: number;
  /** The upcoming maneuver and how far away it is: the map zooms in as a turn comes up. */
  maneuverType?: ManeuverType;
  distanceToManeuverMeters?: number;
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
const DEFAULT_ATTRIBUTION_INSETS = { left: 8, right: 8 };

function toLngLat(p: LatLng): LngLat {
  return [p.lon, p.lat];
}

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
 * nearby cameras and the driver's position. The camera is driven from the trip's own fixes, so
 * the map never starts a second location stream.
 */
export const NavMap = memo(function NavMap({
  scheme,
  route,
  position,
  heading,
  speedMps,
  maneuverType,
  distanceToManeuverMeters,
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
  const routes = useMemo(() => (route && route.shape.length > 1 ? [route] : []), [route]);
  const cameraTypes = useMemo(
    () =>
      visibleTypes ?? (cameras.length > 0 ? [...new Set(cameras.map((c) => c.type))] : NO_TYPES),
    [visibleTypes, cameras],
  );

  const puckStyle = useSettings((st) => st.puckStyle);
  const reduceMotion = useReduceMotion();
  // Wider at speed, closer in town and closer still as a turn comes up.
  const zoom = useFollowZoom({ speedMps, maneuverType, distanceToManeuverMeters, reduceMotion });

  const initialViewState = useMemo(() => {
    const bounds = route ? routeBounds(route) : undefined;
    return { bounds: bounds ?? US_BOUNDS, padding: { top: 80, right: 40, bottom: 80, left: 40 } };
    // Only the first route matters: this is the view before the first fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRegionChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      if (event.nativeEvent.userInteraction) onUserPan();
    },
    [onUserPan],
  );

  const follow =
    following && position
      ? {
          center: toLngLat(position),
          bearing: heading ?? 0,
          pitch: FOLLOW_PITCH,
          zoom,
          padding: { top: padding?.top ?? 0, bottom: padding?.bottom ?? 0 },
          // Fixes arrive about once a second: glide from one to the next.
          duration: 1000,
          easing: 'linear' as const,
        }
      : {};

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
        <Camera initialViewState={initialViewState} {...follow} />

        {routes.length > 0 ? <RouteLayer routes={routes} selectedId={route?.id} /> : null}

        {stops && stops.length > 0 ? (
          <StopsLayer id="trip-stops" stops={stops} firstNumber={firstStopNumber} />
        ) : null}

        <CameraLayer
          id="trip-cameras"
          cameras={cameras}
          visibleTypes={cameraTypes}
          highlightedId={highlightedCameraId}
        />

        <PuckLayer id="trip-puck" position={position} heading={heading} puckStyle={puckStyle} />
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
