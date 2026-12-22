import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/Button';
import { getLanguage } from '../i18n/language';
import { navStrings } from '../i18n/nav';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { NORMAL_GUIDANCE, type GuidanceSizes, type TextSize } from './guidanceSizes';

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
  /** Text sizes and arrangement (Settings → Accessibility → Extra-large guidance text). */
  sizes?: GuidanceSizes['tripBar'];
}

/** Clock time of arrival, e.g. "4:52 PM", in the phone's own format. */
export function formatArrivalTime(nowMs: number, remainingSeconds: number): string {
  const seconds = Number.isFinite(remainingSeconds) && remainingSeconds > 0 ? remainingSeconds : 0;
  // English keeps the phone's own clock format; Spanish is 12-hour US style.
  return new Date(nowMs + seconds * 1000).toLocaleTimeString(
    getLanguage() === 'es' ? 'es-US' : [],
    {
      hour: 'numeric',
      minute: '2-digit',
    },
  );
}

/**
 * The bar at the bottom of a trip: two or three big numbers and the End button. The first stat is
 * emphasised.
 */
export function TripBar({
  stats,
  onEnd,
  endLabel,
  bottomInset = 0,
  sizes = NORMAL_GUIDANCE.tripBar,
}: TripBarProps) {
  const { colors, radius, spacing } = useTheme();
  const { stacked } = sizes;
  return (
    <View
      style={[
        styles.bar,
        stacked ? styles.barStacked : styles.barRow,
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
      <View
        style={[styles.stats, stacked ? styles.statsStacked : styles.statsRow, { gap: spacing.sm }]}
        testID="trip-bar-stats"
      >
        {stats.slice(0, sizes.maxStats).map((stat, i) => (
          <View
            key={stat.label}
            style={stacked ? styles.statStacked : styles.stat}
            accessible
            accessibilityLabel={stat.accessibilityLabel ?? `${stat.label} ${stat.value}`}
          >
            <Text
              style={[
                i === 0 ? styles.primaryValue : styles.value,
                textStyle(i === 0 ? sizes.primary : sizes.secondary),
                { color: i === 0 ? colors.accentText : colors.text },
              ]}
              maxFontSizeMultiplier={
                (i === 0 ? sizes.primary : sizes.secondary).maxFontSizeMultiplier
              }
              numberOfLines={1}
              adjustsFontSizeToFit
              // Stacked, a value has the full width: shrink a very long one no further than 70%.
              minimumFontScale={stacked ? 0.7 : undefined}
              testID={stat.testID}
            >
              {stat.value}
            </Text>
            <Text
              style={[styles.caption, textStyle(sizes.caption), { color: colors.textSecondary }]}
              maxFontSizeMultiplier={sizes.caption.maxFontSizeMultiplier}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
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
    borderTopWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  barRow: { flexDirection: 'row', alignItems: 'center' },
  // Numbers over the full width, End below.
  barStacked: { flexDirection: 'column', alignItems: 'stretch' },
  stats: { flexDirection: 'row', alignItems: 'flex-end' },
  statsRow: { flex: 1 },
  statsStacked: { flexWrap: 'wrap' },
  stat: { flexShrink: 1 },
  statStacked: { flexGrow: 1, flexShrink: 0 },
  primaryValue: { fontFamily: fonts.bold },
  value: { fontFamily: fonts.semibold },
  caption: { fontFamily: fonts.regular },
});

function textStyle({ fontSize, lineHeight }: TextSize) {
  return { fontSize, lineHeight };
}
