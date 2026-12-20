import { formatDistance, spokenDistance, type Maneuver, type Units } from '@sightroute/core';
import { StyleSheet, Text, View } from 'react-native';

import { navStrings } from '../i18n/nav';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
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
}: ManeuverBannerProps) {
  const { colors, radius, spacing, typography } = useTheme();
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
        <Text style={[typography.heading, { color: colors.bannerText }]}>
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
        <ManeuverIcon type={maneuver.type} color={colors.bannerText} size={56} />
        <View style={styles.text}>
          {hasDistance ? (
            <Text
              style={[styles.distance, { color: colors.bannerText }]}
              testID="maneuver-distance"
            >
              {formatDistance(distanceMeters, units)}
            </Text>
          ) : null}
          <Text
            style={[typography.heading, { color: colors.bannerText }]}
            numberOfLines={2}
            testID="maneuver-title"
          >
            {title}
          </Text>
        </View>
      </View>
      {next ? (
        <View
          style={[
            styles.row,
            styles.then,
            { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, gap: spacing.xs },
          ]}
        >
          <Text style={[typography.bodyStrong, { color: colors.bannerSubtext }]}>{b.then}</Text>
          <ManeuverIcon type={next.type} color={colors.bannerSubtext} size={24} />
          <Text
            style={[typography.bodyStrong, styles.text, { color: colors.bannerSubtext }]}
            numberOfLines={1}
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
  distance: { fontSize: 34, lineHeight: 40, fontFamily: fonts.bold },
  then: { backgroundColor: 'rgba(0, 0, 0, 0.18)' },
});
