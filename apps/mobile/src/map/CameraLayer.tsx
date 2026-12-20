import {
  GeoJSONSource,
  Images,
  Layer,
  type LngLat,
  type PressEventWithFeatures,
} from '@maplibre/maplibre-react-native';
import type { Camera, CameraType } from '@sightroute/core';
import { useMemo } from 'react';
import type { NativeSyntheticEvent } from 'react-native';

import { useSettings } from '../state/settings';
import { useTheme } from '../theme/useTheme';
import type { FeatureCollection, Point } from 'geojson';

import {
  cameraPointFeatures,
  cameraWedgeFeatures,
  HEAT_FADE,
  HEAT_MAX_ZOOM,
  WEDGE_MIN_ZOOM,
  type CameraPointFeature,
  type HeatPointFeature,
} from './cameraFeatures';
import {
  CAMERA_GLYPH_SOURCES,
  CLUSTER_PROPERTIES,
  cameraLayerStyles,
  heatmapLayerStyles,
} from './styles';

const SHOWN = { visibility: 'visible' } as const;
const HIDDEN = { visibility: 'none' } as const;
const NO_GLOW = { 'circle-opacity': 0 };

export interface CameraLayerProps {
  /** Cameras to show. The map clusters them at lower zooms. */
  cameras: readonly Camera[];
  /** Camera types to show; others are hidden. */
  visibleTypes: readonly CameraType[];
  /** A single camera was tapped. */
  onPress?: (camera: Camera) => void;
  /** A cluster or grid count was tapped; zoom in around `center`. */
  onPressCluster?: (center: LngLat) => void;
  /**
   * Precomputed grid counts shown alongside `cameras` (see `selectViewport`), for views where
   * feeding every camera would be slow.
   */
  aggregates?: readonly CameraPointFeature[];
  /**
   * Build direction wedges. They only show from `WEDGE_MIN_ZOOM`, so turn this off when zoomed
   * out to keep invisible polygons off the bridge. Default true.
   */
  showWedges?: boolean;
  /** A camera to ring, such as the one being alerted. */
  highlightedId?: string;
  /** Prefix for source and layer ids, when more than one camera layer is on a map. */
  id?: string;
  /**
   * Weighted points for the camera-density heat map (see `selectHeat`). Pass it, even empty, on
   * a map that offers the heat map: the layer is then always mounted under the pins and only
   * shown while `heatmap` is on.
   */
  heat?: readonly HeatPointFeature[];
  /** Show the heat map, and fade the pins in over it as the map zooms in. */
  heatmap?: boolean;
}

const NO_HEAT: readonly HeatPointFeature[] = [];

/**
 * Cameras on the map: a clustered GeoJSON source of colored markers (shape-coded by type when
 * that setting is on) with a white type glyph,
 * clusters colored by their main type and labelled with a count, and, zoomed in, a wedge for
 * each direction a camera faces.
 */
export function CameraLayer({
  cameras,
  visibleTypes,
  onPress,
  onPressCluster,
  aggregates,
  showWedges = true,
  highlightedId,
  id = 'cameras',
  heat,
  heatmap = false,
}: CameraLayerProps) {
  const { colors, scheme } = useTheme();
  const shapedPins = useSettings((s) => s.shapedCameraPins);
  const styles = useMemo(
    () =>
      cameraLayerStyles(
        colors,
        scheme,
        heatmap ? { fadeIn: HEAT_FADE, shapedPins } : { shapedPins },
      ),
    [colors, scheme, heatmap, shapedPins],
  );
  const heatPaint = useMemo(() => heatmapLayerStyles(colors), [colors]);
  const heatData = useMemo<FeatureCollection<Point, { n: number }>>(
    () => ({ type: 'FeatureCollection', features: [...(heatmap && heat ? heat : NO_HEAT)] }),
    [heat, heatmap],
  );

  const byId = useMemo(() => new Map(cameras.map((c) => [c.id, c])), [cameras]);
  const points = useMemo(() => {
    const collection = cameraPointFeatures(cameras, visibleTypes);
    if (aggregates?.length) collection.features.push(...aggregates);
    return collection;
  }, [cameras, visibleTypes, aggregates]);
  const wedges = useMemo(
    () => cameraWedgeFeatures(showWedges ? cameras : [], visibleTypes),
    [cameras, visibleTypes, showWedges],
  );

  const handlePress = (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
    const feature = event.nativeEvent.features[0];
    if (!feature) return;
    event.stopPropagation();
    const props = feature.properties ?? {};
    const camera = typeof props.id === 'string' ? byId.get(props.id) : undefined;
    if (camera) {
      onPress?.(camera);
      return;
    }
    if (feature.geometry.type === 'Point') {
      const [lon, lat] = feature.geometry.coordinates;
      if (lon !== undefined && lat !== undefined) onPressCluster?.([lon, lat]);
    }
  };

  return (
    <>
      <Images images={CAMERA_GLYPH_SOURCES} />
      {heat ? (
        <GeoJSONSource id={`${id}-heat`} data={heatData}>
          <Layer
            type="heatmap"
            id={`${id}-heat`}
            maxzoom={HEAT_MAX_ZOOM}
            paint={heatPaint}
            layout={heatmap ? SHOWN : HIDDEN}
          />
        </GeoJSONSource>
      ) : null}
      <GeoJSONSource id={`${id}-wedges`} data={wedges}>
        <Layer type="fill" id={`${id}-wedge-fill`} minzoom={WEDGE_MIN_ZOOM} paint={styles.wedge} />
        <Layer
          type="line"
          id={`${id}-wedge-line`}
          minzoom={WEDGE_MIN_ZOOM}
          paint={styles.wedgeOutline}
        />
      </GeoJSONSource>
      <GeoJSONSource
        id={`${id}-points`}
        data={points}
        cluster
        clusterRadius={48}
        clusterMaxZoom={13}
        clusterProperties={CLUSTER_PROPERTIES}
        onPress={handlePress}
      >
        <Layer
          type="circle"
          id={`${id}-cluster`}
          filter={styles.clusterFilter}
          paint={styles.clusterCircle}
        />
        <Layer
          type="symbol"
          id={`${id}-cluster-label`}
          filter={styles.clusterFilter}
          layout={styles.clusterLabel.layout}
          paint={styles.clusterLabel.paint}
        />
        {/* Always mounted, so it keeps its place under the markers; matches nothing when no
            camera is highlighted (no camera id is empty). */}
        <Layer
          type="circle"
          id={`${id}-highlight`}
          filter={['all', styles.singleFilter, ['==', ['get', 'id'], highlightedId ?? '']]}
          paint={styles.cameraHighlight}
        />
        {/* Always mounted, so a switch to Night drive can't add it above the pins; hidden in
            Daylight. */}
        <Layer
          type="circle"
          id={`${id}-camera-glow`}
          filter={styles.singleFilter}
          paint={styles.cameraGlow ?? NO_GLOW}
          layout={styles.cameraGlow ? SHOWN : HIDDEN}
        />
        {/* Round pins, or the shape-coded ones (Settings → Accessibility). Both always mounted,
            so switching keeps them in place under the glyphs. */}
        <Layer
          type="circle"
          id={`${id}-camera`}
          filter={styles.singleFilter}
          paint={styles.cameraCircle}
          layout={styles.cameraCircleLayout}
        />
        <Layer
          type="symbol"
          id={`${id}-camera-shape`}
          filter={styles.singleFilter}
          layout={styles.cameraShape}
          paint={styles.cameraGlyphPaint}
        />
        <Layer
          type="symbol"
          id={`${id}-camera-glyph`}
          filter={styles.singleFilter}
          layout={styles.cameraGlyph}
          paint={styles.cameraGlyphPaint}
        />
      </GeoJSONSource>
    </>
  );
}
