import {
  formatDistance,
  haversineMeters,
  type Camera,
  type CameraIndex,
  type CameraType,
  type LatLng,
  type Units,
} from '@sightroute/core';
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Icon, cameraIconName } from '../components/Icon';
import { mapStrings } from '../i18n/map';
import { useTheme } from '../theme/useTheme';
import { facingText } from './cameraFeatures';
import { SearchBar } from './overlays';

/** How far the side panel's list looks: about 5 miles. */
const PANEL_RADIUS_METERS = 8047;
const PANEL_MAX_ITEMS = 30;

export interface NearbyPanelProps {
  index: CameraIndex | null;
  position?: LatLng;
  types: readonly CameraType[];
  units: Units;
  onSelect: (camera: Camera) => void;
  onSearch: () => void;
  onDrive: () => void;
  onLayers: () => void;
}

interface Item {
  camera: Camera;
  distance: number;
}

/**
 * The side panel on wide and unfolded screens: search, quick actions and the cameras nearest
 * to the user.
 */
export function NearbyPanel({
  index,
  position,
  types,
  units,
  onSelect,
  onSearch,
  onDrive,
  onLayers,
}: NearbyPanelProps) {
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  const insets = useSafeAreaInsets();
  const p = mapStrings.panel;

  const items = useMemo<Item[]>(() => {
    if (!index || !position) return [];
    const wanted = new Set(types);
    return index
      .near(position, PANEL_RADIUS_METERS)
      .filter((c) => wanted.has(c.type))
      .slice(0, PANEL_MAX_ITEMS)
      .map((camera) => ({ camera, distance: haversineMeters(position, camera) }));
  }, [index, position, types]);

  const empty = !index
    ? p.loading
    : !position
      ? p.noLocation
      : units === 'metric'
        ? p.emptyMetric
        : p.empty;

  return (
    <View
      testID="nearby-panel"
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + spacing.sm,
          paddingLeft: Math.max(insets.left, spacing.sm),
          paddingRight: spacing.sm,
          gap: spacing.sm,
        },
      ]}
    >
      <SearchBar onPress={onSearch} />
      <View style={[styles.actions, { gap: spacing.xs }]}>
        <Button
          label={mapStrings.drive}
          icon="drive"
          accessibilityHint={mapStrings.driveHint}
          onPress={onDrive}
          style={styles.flex}
        />
        <Button
          label={mapStrings.layers}
          icon="layers"
          variant="secondary"
          accessibilityHint={mapStrings.layersHint}
          onPress={onLayers}
          style={styles.flex}
        />
      </View>
      <Text
        style={[typography.overline, { color: colors.textSecondary }]}
        accessibilityRole="header"
      >
        {p.title.toUpperCase()}
      </Text>
      <FlatList
        data={items}
        keyExtractor={(item) => item.camera.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.sm }}
        ListEmptyComponent={
          <Text style={[typography.body, { color: colors.textSecondary }]}>{empty}</Text>
        }
        renderItem={({ item }) => {
          const typeName = mapStrings.cameraType[item.camera.type];
          const distance = formatDistance(item.distance, units);
          const facing = facingText(item.camera.directions);
          return (
            <Pressable
              onPress={() => onSelect(item.camera)}
              accessibilityRole="button"
              accessibilityLabel={p.item(typeName, distance, facing)}
              style={({ pressed }) => [
                styles.row,
                {
                  minHeight: Math.max(minTouchTarget, 56),
                  gap: spacing.sm,
                  paddingHorizontal: spacing.xs,
                  borderRadius: radius.md,
                  backgroundColor: pressed ? colors.surface : 'transparent',
                },
              ]}
            >
              <View style={[styles.dot, { backgroundColor: colors.camera[item.camera.type] }]}>
                <Icon
                  name={cameraIconName[item.camera.type]}
                  color={colors.onCamera[item.camera.type]}
                  size={18}
                />
              </View>
              <View style={styles.flex}>
                <Text style={[typography.body, { color: colors.text }]}>{typeName}</Text>
                {facing ? (
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    {`${mapStrings.detail.facing} ${facing}`}
                  </Text>
                ) : null}
              </View>
              <Text style={[typography.bodyStrong, { color: colors.text }]}>{distance}</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  actions: { flexDirection: 'row' },
  row: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
