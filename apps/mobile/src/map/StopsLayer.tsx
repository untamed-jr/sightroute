import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import type { LatLng } from '@sightroute/core';
import { useMemo } from 'react';

import { useTheme } from '../theme/useTheme';

export interface StopsLayerProps {
  /** Source id; layer ids are derived from it, so each map can have its own. */
  id: string;
  /** The trip's stops, in the order they are visited. */
  stops: readonly LatLng[];
  /** The number shown on the first stop. Default 1; higher once earlier stops are reached. */
  firstNumber?: number;
}

/**
 * A trip's stops on the map: a dark dot with the stop's number in white, the same marker on the
 * route preview, the trip screen and CarPlay. Drawn over the route line, under the puck.
 *
 * Mounted even with no stops: MapLibre draws layers in the order they were added, so one added
 * later would cover the puck.
 */
export function StopsLayer({ id, stops, firstNumber = 1 }: StopsLayerProps) {
  const { colors } = useTheme();
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, { label: string }>>(
    () => ({
      type: 'FeatureCollection',
      features: stops.map((s, i) => ({
        type: 'Feature',
        properties: { label: String(firstNumber + i) },
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      })),
    }),
    [stops, firstNumber],
  );
  return (
    <GeoJSONSource id={id} data={data}>
      <Layer
        type="circle"
        id={`${id}-circle`}
        paint={{
          'circle-radius': 11,
          'circle-color': colors.text,
          'circle-stroke-color': colors.background,
          'circle-stroke-width': 3,
        }}
      />
      <Layer
        type="symbol"
        id={`${id}-label`}
        layout={{
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 13,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        }}
        paint={{ 'text-color': colors.background }}
      />
    </GeoJSONSource>
  );
}
