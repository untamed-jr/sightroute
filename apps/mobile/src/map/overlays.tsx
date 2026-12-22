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
  maxFontSizeMultiplier,
}: {
  url: string;
  label: string;
  hint: string;
  testID: string;
  maxFontSizeMultiplier?: number;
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
      <Text
        style={[typography.caption, styles.attributionText, { color: colors.textSecondary }]}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** "Powered by Geoapify", linked, for screens that show its routes or search results. */
export function PoweredByGeoapify({ maxFontSizeMultiplier }: { maxFontSizeMultiplier?: number }) {
  return (
    <CreditLink
      url={GEOAPIFY_URL}
      label={mapStrings.poweredBy}
      hint={mapStrings.poweredByHint}
      testID="routing-attribution"
      maxFontSizeMultiplier={maxFontSizeMultiplier}
    />
  );
}

const OVERTURE_URL = 'https://overturemaps.org/';
/** LocationIQ's free plan asks for this link, worded "Search by LocationIQ.com". */
const LOCATIONIQ_URL = 'https://locationiq.com';
const OPENROUTESERVICE_URL = 'https://openrouteservice.org';

/**
 * The credits under a list of search results, which phones show without a map: Geoapify and the
 * OpenStreetMap data it searches; with `locationiq`, the backup that answers when Geoapify is busy
 * (the app can't tell which of the two did; category search has no backup); with `overture`, the
 * businesses from Sightroute's Overture index.
 */
export function SearchCredits({
  locationiq = false,
  overture = false,
}: {
  locationiq?: boolean;
  overture?: boolean;
}) {
  return (
    <View style={styles.searchCredits}>
      <PoweredByGeoapify />
      {locationiq ? (
        <CreditLink
          url={LOCATIONIQ_URL}
          label={mapStrings.searchByLocationiq}
          hint={mapStrings.searchByLocationiqHint}
          testID="locationiq-attribution"
        />
      ) : null}
      <CreditLink
        url={OSM_COPYRIGHT_URL}
        label={mapStrings.osmData}
        hint={mapStrings.attributionHint}
        testID="osm-data-attribution"
      />
      {overture ? (
        <CreditLink
          url={OVERTURE_URL}
          label={mapStrings.placesOverture}
          hint={mapStrings.placesOvertureHint}
          testID="overture-attribution"
        />
      ) : null}
    </View>
  );
}

/**
 * Required OSM attribution, readable on both map themes. With `routing`, also the Geoapify
 * credit, for maps that show its routes or search results. With `backupRouting`, also the
 * openrouteservice credit, since it plans routes when Geoapify is busy and the app can't tell
 * which did: always on the route preview, and on the trip map where there is room for it
 * (`credits.backupRouting` in `nav/guidanceSizes.ts`). `maxFontSizeMultiplier` limits how far the
 * phone's text size grows the credits, on the trip map only.
 */
export function Attribution({
  routing = false,
  backupRouting = false,
  maxFontSizeMultiplier,
}: {
  routing?: boolean;
  backupRouting?: boolean;
  maxFontSizeMultiplier?: number;
}) {
  const osm = (
    <CreditLink
      url={OSM_COPYRIGHT_URL}
      label={mapStrings.attribution}
      hint={mapStrings.attributionHint}
      testID="map-attribution"
      maxFontSizeMultiplier={maxFontSizeMultiplier}
    />
  );
  if (!routing) return osm;
  return (
    <View pointerEvents="box-none" style={styles.credits}>
      {osm}
      <PoweredByGeoapify maxFontSizeMultiplier={maxFontSizeMultiplier} />
      {backupRouting ? (
        <CreditLink
          url={OPENROUTESERVICE_URL}
          label={mapStrings.openrouteservice}
          hint={mapStrings.openrouteserviceHint}
          testID="openrouteservice-attribution"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  searchCredits: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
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
});
