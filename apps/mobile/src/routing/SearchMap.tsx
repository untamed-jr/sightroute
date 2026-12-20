import { Camera, Map as MapView } from '@maplibre/maplibre-react-native';
import type { LatLng } from '@sightroute/core';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Attribution } from '../map/overlays';
import { MAP_STYLES, US_CENTER, US_ZOOM } from '../map/styles';
import { useTheme } from '../theme/useTheme';

/** Zoom around the search bias: the town or neighborhood being searched. */
const NEAR_ZOOM = 11;

/**
 * The map beside search on wide and unfolded screens: a quiet view of the area being searched,
 * with the map credit. Phones show search full-screen without it.
 */
export function SearchMap({ near }: { near?: LatLng }) {
  const { scheme, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const center = near ?? US_CENTER;
  return (
    <View style={styles.fill}>
      <MapView
        style={styles.fill}
        mapStyle={MAP_STYLES[scheme]}
        attribution={false}
        logo={false}
        compass={false}
      >
        <Camera center={[center.lon, center.lat]} zoom={near ? NEAR_ZOOM : US_ZOOM} duration={0} />
      </MapView>
      <View
        pointerEvents="box-none"
        style={[
          styles.attribution,
          { left: spacing.sm, right: spacing.sm, bottom: insets.bottom + spacing.xs },
        ]}
      >
        <Attribution routing />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  attribution: { position: 'absolute' },
});
