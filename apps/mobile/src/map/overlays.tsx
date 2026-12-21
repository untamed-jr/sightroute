import type { Units } from '@sightroute/core';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { mapStrings } from '../i18n/map';
import { useTheme } from '../theme/useTheme';

const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
/** Geoapify's free plan asks for this exact follow-link. */
export const GEOAPIFY_URL = 'https://www.geoapify.com/';

const shadow = {
  shadowColor: '#000000',
  shadowOpacity: 0.22,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 3 },
  elevation: 5,
} as const;

/** The floating search field. It is a button that opens the search screen. */
export function SearchBar({ onPress }: { onPress: () => void }) {
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="search"
      accessibilityLabel={mapStrings.searchLabel}
      accessibilityHint={mapStrings.searchHint}
      testID="map-search"
      style={({ pressed }) => [
        styles.search,
        shadow,
        {
          minHeight: Math.max(minTouchTarget, 52),
          borderRadius: radius.pill,
          backgroundColor: pressed ? colors.surfaceRaised : colors.surface,
          paddingHorizontal: spacing.sm + 2,
          gap: spacing.xs + 2,
        },
      ]}
    >
      <Icon name="search" color={colors.textSecondary} size={22} />
      <Text
        style={[typography.body, styles.flex, { color: colors.textSecondary }]}
        numberOfLines={1}
      >
        {mapStrings.searchPlaceholder}
      </Text>
    </Pressable>
  );
}

/** "12 cameras within 1 mile", as a compact pill. */
export function NearbyBadge({ count, units }: { count: number; units: Units }) {
  const { colors, radius, spacing, typography } = useTheme();
  const label = mapStrings.nearby(count, units);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      testID="nearby-badge"
      style={[
        styles.badge,
        shadow,
        {
          backgroundColor: colors.surface,
          borderRadius: radius.pill,
          paddingHorizontal: spacing.sm - 4,
          paddingVertical: spacing.xs - 2,
          gap: spacing.xxs + 2,
        },
      ]}
    >
      <Icon
        name="camera-alpr"
        color={count > 0 ? colors.camera.alpr : colors.textSecondary}
        size={18}
      />
      <Text style={[typography.bodyStrong, { color: colors.text }]}>
        {mapStrings.nearbyShort(count)}
      </Text>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>
        {units === 'metric' ? '1.6 km' : '1 mi'}
      </Text>
    </View>
  );
}

/** Shown when location is off: the map still works, centered on the US. */
export function LocationBanner({ onEnable }: { onEnable: () => void }) {
  const { colors, radius, spacing, typography } = useTheme();
  const s = mapStrings.locationOff;
  return (
    <View
      testID="location-banner"
      style={[
        styles.banner,
        shadow,
        {
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          padding: spacing.sm,
          gap: spacing.sm,
        },
      ]}
    >
      <View style={styles.flex} accessible accessibilityLabel={`${s.title}. ${s.body}`}>
        <Text style={[typography.bodyStrong, { color: colors.text }]}>{s.title}</Text>
        <Text style={[typography.caption, { color: colors.textSecondary }]}>{s.body}</Text>
      </View>
      <Button
        label={s.action}
        accessibilityHint={s.actionHint}
        onPress={onEnable}
        variant="secondary"
        style={styles.bannerButton}
      />
    </View>
  );
}

function CreditLink({
  url,
  label,
  hint,
  testID,
}: {
  url: string;
  label: string;
  hint: string;
  testID: string;
}) {
  const { colors, typography } = useTheme();
  return (
    <Pressable
      onPress={() => Linking.openURL(url).catch(() => undefined)}
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={8}
      testID={testID}
      style={[styles.attribution, { backgroundColor: colors.surface }]}
    >
      <Text style={[typography.caption, styles.attributionText, { color: colors.textSecondary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** "Powered by Geoapify", linked, for screens that show its routes or search results. */
export function PoweredByGeoapify() {
  return (
    <CreditLink
      url={GEOAPIFY_URL}
      label={mapStrings.poweredBy}
      hint={mapStrings.poweredByHint}
      testID="routing-attribution"
    />
  );
}

const OVERTURE_URL = 'https://overturemaps.org/';
const TOMTOM_URL = 'https://www.tomtom.com/';

/**
 * Credits for business search results: Overture Maps when any came from Sightroute's index, and
 * TomTom when any came from its fallback.
 */
export function BusinessCredits({ overture, tomtom }: { overture: boolean; tomtom: boolean }) {
  if (!overture && !tomtom) return null;
  return (
    <View style={styles.businessCredits}>
      {overture ? (
        <CreditLink
          url={OVERTURE_URL}
          label={mapStrings.placesOverture}
          hint={mapStrings.placesOvertureHint}
          testID="overture-attribution"
        />
      ) : null}
      {tomtom ? (
        <CreditLink
          url={TOMTOM_URL}
          label={mapStrings.searchByTomtom}
          hint={mapStrings.searchByTomtomHint}
          testID="tomtom-attribution"
        />
      ) : null}
    </View>
  );
}

/**
 * Required OSM attribution, readable on both map themes. With `routing`, also the Geoapify
 * credit, for maps that show its routes or search results.
 */
export function Attribution({ routing = false }: { routing?: boolean }) {
  const osm = (
    <CreditLink
      url={OSM_COPYRIGHT_URL}
      label={mapStrings.attribution}
      hint={mapStrings.attributionHint}
      testID="map-attribution"
    />
  );
  if (!routing) return osm;
  return (
    <View pointerEvents="box-none" style={styles.credits}>
      {osm}
      <PoweredByGeoapify />
    </View>
  );
}

/** The Drive button: the one prominent action on the map. */
export function DriveButton({ onPress }: { onPress: () => void }) {
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={mapStrings.drive}
      accessibilityHint={mapStrings.driveHint}
      testID="map-drive"
      style={({ pressed }) => [
        styles.drive,
        shadow,
        {
          minHeight: Math.max(minTouchTarget, 56),
          borderRadius: radius.pill,
          backgroundColor: colors.accent,
          paddingHorizontal: spacing.md - 2,
          gap: spacing.xs,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Icon name="drive" color={colors.onAccent} size={24} />
      <Text style={[typography.label, { color: colors.onAccent }]}>{mapStrings.drive}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  businessCredits: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  flex: { flex: 1 },
  search: { flexDirection: 'row', alignItems: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end' },
  banner: { flexDirection: 'row', alignItems: 'center' },
  bannerButton: { paddingHorizontal: 16 },
  attribution: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    opacity: 0.9,
  },
  attributionText: { fontSize: 11, lineHeight: 14 },
  credits: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  drive: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
