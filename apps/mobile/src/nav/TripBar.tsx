import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/Button';
import { navStrings } from '../i18n/nav';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

export interface TripStat {
  /** Small caption, e.g. "Arrival". */
  label: string;
  /** Big value, e.g. "4:52 PM". */
  value: string;
  /** Spoken instead of "label value" when the visible text needs help (e.g. units). */
  accessibilityLabel?: string;
  testID?: string;
}

export interface TripBarProps {
  stats: TripStat[];
  onEnd: () => void;
  /** Spoken label of the End button ("End trip" / "End Drive mode"). */
  endLabel: string;
  /** Extra space under the bar for the home indicator. */
  bottomInset?: number;
}

/** Clock time of arrival, e.g. "4:52 PM", in the phone's own format. */
export function formatArrivalTime(nowMs: number, remainingSeconds: number): string {
  const seconds = Number.isFinite(remainingSeconds) && remainingSeconds > 0 ? remainingSeconds : 0;
  return new Date(nowMs + seconds * 1000).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * The bar at the bottom of a trip: two or three big numbers and the End button. The first stat is
 * emphasised.
 */
export function TripBar({ stats, onEnd, endLabel, bottomInset = 0 }: TripBarProps) {
  const { colors, radius, spacing, typography } = useTheme();
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderTopLeftRadius: radius.md,
          borderTopRightRadius: radius.md,
          paddingHorizontal: spacing.sm,
          paddingTop: spacing.sm,
          paddingBottom: spacing.sm + bottomInset,
          gap: spacing.sm,
        },
      ]}
      testID="trip-bar"
    >
      <View style={[styles.stats, { gap: spacing.sm }]}>
        {stats.map((stat, i) => (
          <View
            key={stat.label}
            style={styles.stat}
            accessible
            accessibilityLabel={stat.accessibilityLabel ?? `${stat.label} ${stat.value}`}
          >
            <Text
              style={[
                i === 0 ? styles.primaryValue : typography.heading,
                { color: i === 0 ? colors.accentText : colors.text },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              testID={stat.testID}
            >
              {stat.value}
            </Text>
            <Text style={[typography.caption, { color: colors.textSecondary }]} numberOfLines={1}>
              {stat.label}
            </Text>
          </View>
        ))}
      </View>
      <Button
        label={navStrings.tripBar.end}
        accessibilityLabel={endLabel}
        accessibilityHint={navStrings.tripBar.endHint}
        variant="danger"
        onPress={onEnd}
        testID="end-trip"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  stats: { flex: 1, flexDirection: 'row', alignItems: 'flex-end' },
  stat: { flexShrink: 1 },
  primaryValue: { fontSize: 26, lineHeight: 32, fontFamily: fonts.bold },
});
