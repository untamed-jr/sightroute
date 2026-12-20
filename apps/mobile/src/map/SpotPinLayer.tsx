import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';

import { useTheme } from '../theme/useTheme';

/** Marks the point a camera report would go, while the spot sheet is open. */
export function SpotPinLayer({ lat, lon }: { lat: number; lon: number }) {
  const { colors } = useTheme();
  const data = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'Point' as const, coordinates: [lon, lat] },
        },
      ],
    }),
    [lat, lon],
  );
  return (
    <GeoJSONSource id="spot-pin" data={data}>
      <Layer
        type="circle"
        id="spot-pin-halo"
        paint={{ 'circle-radius': 22, 'circle-color': colors.accent, 'circle-opacity': 0.25 }}
      />
      <Layer
        type="circle"
        id="spot-pin-dot"
        paint={{
          'circle-radius': 9,
          'circle-color': colors.accent,
          'circle-stroke-color': colors.surface,
          'circle-stroke-width': 3,
        }}
      />
    </GeoJSONSource>
  );
}
