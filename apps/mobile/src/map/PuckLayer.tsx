import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native';
import type { LatLng } from '@sightroute/core';
import { useMemo } from 'react';

import type { PuckStyle } from '../state/settings';
import { palette } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { PUCK_IMAGE_NAMES, PUCK_IMAGES } from './puckImages';

export interface PuckLayerProps {
  /** Prefix for the source and layer ids. */
  id: string;
  position?: LatLng;
  /** Direction of travel, degrees from north. A vehicle marker points this way. */
  heading?: number;
  puckStyle: PuckStyle;
}

/**
 * The driver on a trip map: the original dot and halo, or a vehicle marker chosen in Settings,
 * turned to the direction of travel and lying flat on a tilted map. Without a known heading (not
 * moving yet, or CarPlay's map outside a trip) the dot is drawn instead.
 */
export function PuckLayer({ id, position, heading, puckStyle }: PuckLayerProps) {
  // Blue in Daylight, teal in Night drive.
  const accent = useTheme().colors.accent;
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: position
        ? [
            {
              type: 'Feature',
              properties: { heading: heading ?? 0 },
              geometry: { type: 'Point', coordinates: [position.lon, position.lat] },
            },
          ]
        : [],
    }),
    [position, heading],
  );

  // A vehicle pointing the wrong way is worse than a dot: no course yet, no vehicle.
  const hasHeading = heading !== undefined && Number.isFinite(heading);
  if (puckStyle === 'dot' || !hasHeading) {
    return (
      <GeoJSONSource id={id} data={data}>
        <Layer
          id={`${id}-halo`}
          type="circle"
          paint={{
            'circle-color': accent,
            'circle-opacity': 0.25,
            'circle-radius': 20,
            'circle-pitch-alignment': 'map',
          }}
        />
        <Layer
          id={`${id}-dot`}
          type="circle"
          paint={{
            'circle-color': accent,
            'circle-radius': 9,
            'circle-stroke-color': palette.white,
            'circle-stroke-width': 3,
            'circle-pitch-alignment': 'map',
          }}
        />
      </GeoJSONSource>
    );
  }

  return (
    <>
      <Images images={PUCK_IMAGES} />
      <GeoJSONSource id={id} data={data}>
        <Layer
          id={`${id}-halo`}
          type="circle"
          paint={{
            'circle-color': accent,
            'circle-opacity': 0.18,
            'circle-radius': 24,
            'circle-pitch-alignment': 'map',
          }}
        />
        <Layer
          id={`${id}-vehicle`}
          type="symbol"
          layout={{
            'icon-image': PUCK_IMAGE_NAMES[puckStyle],
            'icon-rotate': ['get', 'heading'],
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }}
        />
      </GeoJSONSource>
    </>
  );
}
