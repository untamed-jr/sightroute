import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapView,
  type CameraProps,
  type LngLatBounds,
} from '@maplibre/maplibre-react-native';
import type { LatLng, Place, RouteCameraHit, ScoredRoute } from '@sightroute/core';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { routingStrings } from '../i18n/routing';
import { Attribution } from '../map/overlays';
import { RouteLayer } from '../map/RouteLayer';
import { StopsLayer } from '../map/StopsLayer';
import { MAP_STYLES } from '../map/styles';
import { useTheme } from '../theme/useTheme';

export interface RoutePreviewMapProps {
  routes: ScoredRoute[];
  selectedId?: string;
  /** Cameras on the selected route (every alert type), drawn highlighted. */
  cameraHits: RouteCameraHit[];
  destination: Place;
  /** The trip's stops, in order, drawn numbered. */
  stops?: readonly LatLng[];
  onSelectRoute: (id: string) => void;
  /** Map area covered by other UI, in points: routes are framed inside the rest. */
  insets: { top: number; bottom: number; left: number; right: number };
}

const NO_STOPS: readonly LatLng[] = [];

function coords(p: LatLng): [number, number] {
  return [p.lon, p.lat];
}

/** West, south, east, north around every route, the destination and any stops. */
export function boundsOf(
  routes: ScoredRoute[],
  destination: LatLng,
  stops: readonly LatLng[] = [],
): LngLatBounds {
  let west = destination.lon;
  let east = destination.lon;
  let south = destination.lat;
  let north = destination.lat;
  for (const points of [stops, ...routes.map((r) => r.shape)]) {
    for (const p of points) {
      if (p.lon < west) west = p.lon;
      if (p.lon > east) east = p.lon;
      if (p.lat < south) south = p.lat;
      if (p.lat > north) north = p.lat;
    }
  }
  return [west, south, east, north];
}

/**
 * The route preview map: every route, the selected one bold in the accent color over muted
 * alternates, the cameras on the selected route highlighted, and the destination. Tapping a line
 * selects that route.
 */
export function RoutePreviewMap({
  routes,
  selectedId,
  cameraHits,
  destination,
  stops = NO_STOPS,
  onSelectRoute,
  insets,
}: RoutePreviewMapProps) {
  const { scheme, colors, spacing } = useTheme();

  const endpoints = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => {
    const selected = routes.find((r) => r.id === selectedId) ?? routes[0];
    const start = selected?.shape[0];
    const features: GeoJSON.Feature<GeoJSON.Point>[] = [
      {
        type: 'Feature',
        properties: { kind: 'destination' },
        geometry: { type: 'Point', coordinates: coords(destination) },
      },
    ];
    if (start) {
      features.push({
        type: 'Feature',
        properties: { kind: 'origin' },
        geometry: { type: 'Point', coordinates: coords(start) },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [routes, selectedId, destination]);

  // Frame the routes only when they or the free map area change, not on every render, so the
  // map doesn't jump back while the user is panning.
  const { top, bottom, left, right } = insets;
  const cameraStop = useMemo<CameraProps>(() => {
    const padding = {
      top: top + spacing.md,
      bottom: bottom + spacing.md,
      left: left + spacing.md,
      right: right + spacing.md,
    };
    return routes.length > 0
      ? { bounds: boundsOf(routes, destination, stops), padding, duration: 600, easing: 'ease' }
      : { center: coords(destination), zoom: 13, padding, duration: 600, easing: 'ease' };
  }, [routes, destination, stops, top, bottom, left, right, spacing.md]);

  const casing = colors.background;

  return (
    <View style={styles.fill} accessibilityLabel={routingStrings.route.mapLabel}>
      <MapView
        style={styles.fill}
        mapStyle={MAP_STYLES[scheme]}
        attribution={false}
        logo={false}
        compass={false}
      >
        <Camera {...cameraStop} />

        <RouteLayer
          routes={routes}
          selectedId={selectedId}
          hits={cameraHits}
          onPressRoute={onSelectRoute}
        />

        <GeoJSONSource id="route-preview-endpoints" data={endpoints}>
          <Layer
            type="circle"
            id="route-preview-endpoint-dots"
            paint={{
              'circle-radius': ['match', ['get', 'kind'], 'destination', 9, 6],
              'circle-color': ['match', ['get', 'kind'], 'destination', colors.text, casing],
              'circle-stroke-width': 3,
              'circle-stroke-color': [
                'match',
                ['get', 'kind'],
                'destination',
                casing,
                colors.accent,
              ],
            }}
          />
        </GeoJSONSource>

        <StopsLayer id="route-preview-stops" stops={stops} />
      </MapView>

      {/* Map data and tiles credit, clear of the panel (Global Constraints). */}
      <View
        pointerEvents="box-none"
        style={[
          styles.attribution,
          {
            left: insets.left + spacing.xs,
            right: insets.right + spacing.xs,
            bottom: insets.bottom + spacing.xs,
          },
        ]}
      >
        <Attribution routing backupRouting />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  attribution: { position: 'absolute' },
});
