import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import type { Route, RouteCameraHit } from '@sightroute/core';
import type { FeatureCollection, LineString } from 'geojson';
import { useMemo } from 'react';

import { useTheme } from '../theme/useTheme';
import { CameraLayer } from './CameraLayer';
import { routeLayerStyles } from './styles';

export interface RouteLayerProps {
  routes: readonly Route[];
  /** The route drawn on top in the accent color; others are drawn muted underneath. */
  selectedId?: string;
  /** Cameras on the selected route, highlighted on the line. */
  hits?: readonly RouteCameraHit[];
  /** Called with a route's id when its line is tapped. */
  onPressRoute?: (id: string) => void;
}

/** Extra tap area around a route line, in points: lines are thin under a finger. */
const ROUTE_HITBOX = { top: 12, bottom: 12, left: 12, right: 12 };

function lines(routes: readonly Route[]): FeatureCollection<LineString, { id: string }> {
  return {
    type: 'FeatureCollection',
    features: routes.map((r) => ({
      type: 'Feature',
      id: r.id,
      geometry: { type: 'LineString', coordinates: r.shape.map((p) => [p.lon, p.lat]) },
      properties: { id: r.id },
    })),
  };
}

/** Route lines for route preview and navigation, with the cameras on the selected route. */
export function RouteLayer({ routes, selectedId, hits, onPressRoute }: RouteLayerProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => routeLayerStyles(colors), [colors]);
  const selected = useMemo(
    () => lines(routes.filter((r) => r.id === selectedId)),
    [routes, selectedId],
  );
  const alternates = useMemo(
    () => lines(routes.filter((r) => r.id !== selectedId)),
    [routes, selectedId],
  );
  const hitCameras = useMemo(() => (hits ?? []).map((h) => h.camera), [hits]);
  const hitTypes = useMemo(() => [...new Set(hitCameras.map((c) => c.type))], [hitCameras]);

  return (
    <>
      <GeoJSONSource
        id="routes-alternate"
        data={alternates}
        hitbox={ROUTE_HITBOX}
        onPress={(e) => {
          const id = e.nativeEvent.features[0]?.properties?.id;
          if (typeof id === 'string' && onPressRoute) {
            e.stopPropagation();
            onPressRoute(id);
          }
        }}
      >
        <Layer
          type="line"
          id="routes-alternate-line"
          layout={styles.lineLayout}
          paint={styles.alternate}
        />
      </GeoJSONSource>
      <GeoJSONSource id="routes-selected" data={selected}>
        <Layer
          type="line"
          id="routes-selected-casing"
          layout={styles.lineLayout}
          paint={styles.casing}
        />
        <Layer
          type="line"
          id="routes-selected-line"
          layout={styles.lineLayout}
          paint={styles.selected}
        />
      </GeoJSONSource>
      {hitCameras.length > 0 ? (
        <CameraLayer id="route-cameras" cameras={hitCameras} visibleTypes={hitTypes} />
      ) : null}
    </>
  );
}
