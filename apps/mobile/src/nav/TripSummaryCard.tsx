import type { Units } from '@sightroute/core';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { drivingStrings } from '../i18n/driving';
import { useTheme } from '../theme/useTheme';
import { tripSummaryText, type TripSummary } from './tripSummary';

export interface TripSummaryCardProps {
  summary: TripSummary;
  units: Units;
  /** Back to the map. */
  onDone: () => void;
  /** Extra content above the Done button, such as the offer to save a parking spot. */
  footer?: ReactNode;
}

/**
 * The card at the end of a trip, over the map: arrived or ended, the destination, time and
 * distance, and the cameras passed. Shown once; nothing in it is saved.
 */
export function TripSummaryCard({ summary, units, onDone, footer }: TripSummaryCardProps) {
  const { colors, spacing, radius, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const text = tripSummaryText(summary, units);
  const arrived = summary.outcome === 'arrived';
  // The card replaces the guidance without moving focus, so read it out once when it appears.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      [text.title, text.destination, text.stats, text.cameras].filter(Boolean).join('. '),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={[styles.scrim, { backgroundColor: colors.overlay }]}>
      <View
        style={{
          backgroundColor: colors.surface,
          borderTopLeftRadius: radius.md,
          borderTopRightRadius: radius.md,
          padding: spacing.md,
          paddingBottom: spacing.md + insets.bottom,
          gap: spacing.sm,
        }}
        accessibilityViewIsModal
        testID={arrived ? 'arrived-sheet' : 'trip-summary'}
      >
        <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
          {text.title}
        </Text>
        {text.destination ? (
          <Text style={[typography.body, { color: colors.textSecondary }]}>{text.destination}</Text>
        ) : null}
        <Text style={[typography.bodyStrong, { color: colors.text }]} testID="trip-summary-stats">
          {text.stats}
        </Text>
        {text.cameras ? (
          <Text style={[typography.body, { color: colors.text }]} testID="trip-summary-cameras">
            {text.cameras}
          </Text>
        ) : null}
        {footer}
        <Button
          label={drivingStrings.summary.done}
          accessibilityHint={drivingStrings.summary.doneHint}
          onPress={onDone}
          testID={arrived ? 'arrived-done' : 'trip-summary-done'}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
  },
});
