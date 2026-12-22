import { GeoJSONSource, Layer, type GeoJSONSourceRef } from '@maplibre/maplibre-react-native';
import { memo, useMemo, type Ref } from 'react';

import { chunkFeatures, type RouteTrack } from '../nav/routeTrack';
import { useTheme } from '../theme/useTheme';
import { routeLayerStyles } from './styles';

export interface TripLineProps {
  /** Prefix for the source and layer ids. */
  id: string;
  track: RouteTrack | null;
  /** The first chunk of the line drawn whole; the ones before it are left to the near line. */
  fromChunk: number;
  /** The near line's source: `liveMap.ts` redraws it as the car moves, without a render. */
  nearRef: Ref<GeoJSONSourceRef>;
}

const NO_LINE: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * The route still to drive, starting at the car: the part behind it is gone, as in Apple Maps.
 *
 * Two sources, because a whole route is too heavy to rebuild for every frame:
 * - the line in chunks of `CHUNK_METERS`, sent once per route; a filter drops the chunks the car
 *   has reached, about every quarter mile;
 * - the near line, from the car to the end of the next chunk: a few points, redrawn each frame.
 *
 * (MapLibre Native 6 has no `line-trim-offset`, and a `line-gradient` is drawn from 256 colors,
 * which over a 20 mile route is a step of 400 feet.)
 *
 * Always mounted, also with no route: MapLibre draws layers in the order they were added, so a
 * line added when a trip starts would cover the marker.
 */
export const TripLine = memo(function TripLine({ id, track, fromChunk, nearRef }: TripLineProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => routeLayerStyles(colors), [colors]);
  const chunks = useMemo(() => chunkFeatures(track), [track]);
  // Flat ends: round ones would show the casing's edge across the line where the two meet.
  const nearLayout = useMemo(
    () => ({ ...styles.lineLayout, 'line-cap': 'butt' as const }),
    [styles],
  );
  const filter = useMemo(
    () => ['>=', ['get', 'i'], fromChunk] as ['>=', ['get', string], number],
    [fromChunk],
  );
  return (
    <>
      <GeoJSONSource id={`${id}-far`} data={chunks}>
        <Layer
          type="line"
          id={`${id}-far-casing`}
          filter={filter}
          layout={styles.lineLayout}
          paint={styles.casing}
        />
        <Layer
          type="line"
          id={`${id}-far-line`}
          filter={filter}
          layout={styles.lineLayout}
          paint={styles.selected}
        />
      </GeoJSONSource>
      <GeoJSONSource id={`${id}-near`} data={NO_LINE} ref={nearRef}>
        <Layer type="line" id={`${id}-near-casing`} layout={nearLayout} paint={styles.casing} />
        <Layer type="line" id={`${id}-near-line`} layout={nearLayout} paint={styles.selected} />
      </GeoJSONSource>
    </>
  );
});
