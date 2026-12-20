import { GeoJSONSource, Layer, type PressEventWithFeatures } from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';
import type { NativeSyntheticEvent } from 'react-native';

import type { ParkingSpot } from '../state/parking';
import { useTheme } from '../theme/useTheme';

/** The saved parking spot as a blue circle with a white "P". */
export function ParkingLayer({ spot, onPress }: { spot: ParkingSpot; onPress: () => void }) {
  const { colors } = useTheme();
  const data = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: { type: 'Point' as const, coordinates: [spot.lon, spot.lat] },
        },
      ],
    }),
    [spot.lat, spot.lon],
  );
  const handle = (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
    event.stopPropagation();
    onPress();
  };
  return (
    <GeoJSONSource id="parking" data={data} onPress={handle}>
      <Layer
        type="circle"
        id="parking-circle"
        paint={{
          'circle-radius': 16,
          'circle-color': '#2F6FDE',
          'circle-stroke-color': colors.surface,
          'circle-stroke-width': 3,
        }}
      />
      <Layer
        type="symbol"
        id="parking-glyph"
        layout={{
          'text-field': 'P',
          'text-font': ['Noto Sans Bold'],
          'text-size': 18,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        }}
        paint={{ 'text-color': '#FFFFFF' }}
      />
    </GeoJSONSource>
  );
}
