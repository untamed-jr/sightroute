import { formatDistance, type Maneuver, type Units } from '@sightroute/core';
import { StyleSheet, Text, View } from 'react-native';

import { navStrings } from '../i18n/nav';
import { spokenDistance } from '../i18n/spoken';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { NORMAL_GUIDANCE, type GuidanceSizes } from './guidanceSizes';
import { ManeuverIcon } from './ManeuverIcon';

export interface ManeuverBannerProps {
  /** The upcoming maneuver. Without one the banner shows `placeholder`. */
  maneuver?: Maneuver;
  /** Distance to that maneuver, in meters. */
  distanceMeters?: number;
  /** The maneuver after it, shown small as "Then". */
  next?: Maneuver;
  units: Units;
  /** Shown while there is no maneuver yet (e.g. waiting for the first fix). */
  placeholder?: string;
  /** Text and icon sizes (Settings → Accessibility → Extra-large guidance text). */
  sizes?: GuidanceSizes['banner'];
}

/** What to show under the distance: the street to turn onto, else the instruction. */
export function maneuverTitle(maneuver: Maneuver): string {
  const street = maneuver.streetNames.filter((n) => n.trim().length > 0).join(' / ');
  if (maneuver.type === 'arrive') return maneuver.instruction || navStrings.banner.arriving;
  return street || maneuver.instruction;
}

/**
 * The guidance banner at the top of the map: a big turn arrow, the distance to the turn and the
 * street. Made to be read in a glance, so it holds three things and nothing else. Dark navy in
 * Daylight and navy glass in Night drive.
 */
export function ManeuverBanner({
  maneuver,
  distanceMeters,
  next,
  units,
  placeholder,
  sizes = NORMAL_GUIDANCE.banner,
}: ManeuverBannerProps) {
  const { colors, radius, spacing } = useTheme();
  const b = navStrings.banner;

  if (!maneuver) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: colors.banner, borderRadius: radius.md, padding: spacing.sm },
        ]}
        accessibilityRole="header"
        testID="maneuver-banner"
      >
        <Text
          style={[styles.title, textStyle(sizes.title), { color: colors.bannerText }]}
          maxFontSizeMultiplier={sizes.title.maxFontSizeMultiplier}
        >
          {placeholder ?? b.starting}
        </Text>
      </View>
    );
  }

  const title = maneuverTitle(maneuver);
  const hasDistance = distanceMeters !== undefined && Number.isFinite(distanceMeters);
  const spoken = maneuver.verbalPre ?? maneuver.instruction;
  const label = hasDistance
    ? b.accessibility(spokenDistance(distanceMeters, units), spoken)
    : spoken;

  return (
    <View
      style={[styles.card, { backgroundColor: colors.banner, borderRadius: radius.md }]}
      accessible
      accessibilityRole="header"
      accessibilityLabel={label}
      testID="maneuver-banner"
    >
      <View style={[styles.row, { padding: spacing.sm, gap: spacing.sm }]}>
        <ManeuverIcon type={maneuver.type} color={colors.bannerText} size={sizes.icon} />
        <View style={styles.text}>
          {hasDistance ? (
            <Text
              style={[styles.distance, textStyle(sizes.distance), { color: colors.bannerText }]}
              maxFontSizeMultiplier={sizes.distance.maxFontSizeMultiplier}
              testID="maneuver-distance"
            >
              {formatDistance(distanceMeters, units)}
            </Text>
          ) : null}
          <Text
            style={[styles.title, textStyle(sizes.title), { color: colors.bannerText }]}
            maxFontSizeMultiplier={sizes.title.maxFontSizeMultiplier}
            numberOfLines={sizes.titleLines}
            testID="maneuver-title"
          >
            {title}
          </Text>
        </View>
      </View>
      {next && sizes.showThen ? (
        <View
          style={[
            styles.row,
            styles.thenRow,
            { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, gap: spacing.xs },
          ]}
        >
          <Text
            style={[styles.then, textStyle(sizes.then), { color: colors.bannerSubtext }]}
            maxFontSizeMultiplier={sizes.then.maxFontSizeMultiplier}
          >
            {b.then}
          </Text>
          <ManeuverIcon type={next.type} color={colors.bannerSubtext} size={sizes.thenIcon} />
          <Text
            style={[
              styles.then,
              textStyle(sizes.then),
              styles.text,
              { color: colors.bannerSubtext },
            ]}
            maxFontSizeMultiplier={sizes.then.maxFontSizeMultiplier}
            numberOfLines={1}
            testID="maneuver-then"
          >
            {maneuverTitle(next)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1 },
  distance: { fontFamily: fonts.bold },
  title: { fontFamily: fonts.semibold },
  then: { fontFamily: fonts.semibold },
  thenRow: { backgroundColor: 'rgba(0, 0, 0, 0.18)' },
});

function textStyle({ fontSize, lineHeight }: { fontSize: number; lineHeight: number }) {
  return { fontSize, lineHeight };
}
