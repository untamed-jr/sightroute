import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native';
import type { LatLng } from '@sightroute/core';
import { useMemo } from 'react';

import type { PuckStyle } from '../state/settings';
import { palette } from '../theme/tokens';

type VehicleStyle = Exclude<PuckStyle, 'dot'>;

/** Map image names for the vehicle markers; distinct from the camera glyphs' names. */
export const PUCK_IMAGE_NAMES: Record<VehicleStyle, string> = {
  arrow: 'puck-arrow',
  car: 'puck-car',
  sports: 'puck-sports',
  pickup: 'puck-pickup',
  motorbike: 'puck-motorbike',
};

/** Rendered from brand/puck/*.svg by `node scripts/render-icons.mjs --pucks`. */
export const PUCK_IMAGES: Record<string, number> = {
  /* eslint-disable @typescript-eslint/no-require-imports */
  'puck-arrow': require('../../assets/puck/arrow.png') as number,
  'puck-car': require('../../assets/puck/car.png') as number,
  'puck-sports': require('../../assets/puck/sports.png') as number,
  'puck-pickup': require('../../assets/puck/pickup.png') as number,
  'puck-motorbike': require('../../assets/puck/motorbike.png') as number,
  /* eslint-enable @typescript-eslint/no-require-imports */
};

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
 * turned to the direction of travel and lying flat on a tilted map.
 */
export function PuckLayer({ id, position, heading, puckStyle }: PuckLayerProps) {
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: position
        ? [
            {
              type: 'Feature',
              properties: {
                heading: heading !== undefined && Number.isFinite(heading) ? heading : 0,
              },
              geometry: { type: 'Point', coordinates: [position.lon, position.lat] },
            },
          ]
        : [],
    }),
    [position, heading],
  );

  if (puckStyle === 'dot') {
    return (
      <GeoJSONSource id={id} data={data}>
        <Layer
          id={`${id}-halo`}
          type="circle"
          paint={{
            'circle-color': palette.accent,
            'circle-opacity': 0.25,
            'circle-radius': 20,
            'circle-pitch-alignment': 'map',
          }}
        />
        <Layer
          id={`${id}-dot`}
          type="circle"
          paint={{
            'circle-color': palette.accent,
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
            'circle-color': palette.accent,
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
