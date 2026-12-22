import {
  GeoJSONSource,
  Images,
  Layer,
  type GeoJSONSourceRef,
} from '@maplibre/maplibre-react-native';
import type { LatLng } from '@sightroute/core';
import { memo, useMemo, type Ref } from 'react';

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

export interface LivePuckLayerProps {
  id: string;
  /** Whether the direction of travel is known; until then the dot is drawn. */
  hasHeading: boolean;
  puckStyle: PuckStyle;
  /** The marker's source: `liveMap.ts` moves it by setting its data, without a render. */
  sourceRef: Ref<GeoJSONSourceRef>;
}

/** The marker's map data. */
export function puckData(
  position: LatLng | undefined,
  heading: number | undefined,
): GeoJSON.FeatureCollection<GeoJSON.Point, { heading: number }> {
  return {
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
  };
}

const NO_PUCK = puckData(undefined, undefined);

/**
 * The driver on a trip map: the original dot and halo, or a vehicle marker chosen in Settings,
 * turned to the direction of travel and lying flat on a tilted map. Without a known heading (not
 * moving yet, or CarPlay's map outside a trip) the dot is drawn instead.
 */
export function PuckLayer({ id, position, heading, puckStyle }: PuckLayerProps) {
  const data = useMemo(() => puckData(position, heading), [position, heading]);
  return (
    <PuckLayers
      id={id}
      data={data}
      hasHeading={heading !== undefined && Number.isFinite(heading)}
      puckStyle={puckStyle}
    />
  );
}

/** The same marker, moved between renders through `sourceRef`. */
export const LivePuckLayer = memo(function LivePuckLayer(props: LivePuckLayerProps) {
  return <PuckLayers {...props} data={NO_PUCK} />;
});

function PuckLayers({
  id,
  data,
  hasHeading,
  puckStyle,
  sourceRef,
}: {
  id: string;
  data: GeoJSON.FeatureCollection<GeoJSON.Point>;
  hasHeading: boolean;
  puckStyle: PuckStyle;
  sourceRef?: Ref<GeoJSONSourceRef>;
}) {
  // Blue in Daylight, teal in Night drive.
  const accent = useTheme().colors.accent;
  // A vehicle pointing the wrong way is worse than a dot: no course yet, no vehicle.
  if (puckStyle === 'dot' || !hasHeading) {
    return (
      <GeoJSONSource id={id} data={data} ref={sourceRef}>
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
      <GeoJSONSource id={id} data={data} ref={sourceRef}>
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
