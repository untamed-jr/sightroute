import type { Units } from '@sightroute/core';
import { StyleSheet, Text, View } from 'react-native';

import { drivingStrings } from '../i18n/driving';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import type { SpeedReadout } from './speedReadout';

/** Large text still fits the sign; past this the sign would cover too much of the map. */
const MAX_FONT_SCALE = 1.6;

export interface SpeedLimitSignProps {
  readout: SpeedReadout;
  units: Units;
}

/**
 * A US-style speed limit sign (white, black border, "SPEED LIMIT" over the number) with the
 * driver's speed beside it. The sign shows only where the limit is known; the speed only with a
 * valid GPS speed. Over the limit by the chosen threshold, the speed turns red, and the label
 * says so too, since colour alone is not enough.
 *
 * One accessible element with a summary label. Not a live region: it changes every second.
 */
export function SpeedLimitSign({ readout, units }: SpeedLimitSignProps) {
  const { colors, spacing, radius, typography } = useTheme();
  const { limit, speed, over } = readout;
  if (limit === null && speed === null) return null;
  const unit = drivingStrings.speed.unit[units];

  return (
    <View
      accessible
      accessibilityLabel={drivingStrings.speed.label(limit, speed, unit, over)}
      style={[styles.row, { gap: spacing.xs }]}
      testID="speed-readout"
    >
      {limit !== null ? (
        <View style={styles.sign} testID="speed-limit-sign">
          <Text style={styles.signWord} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {drivingStrings.speed.signTop}
          </Text>
          <Text style={styles.signWord} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {drivingStrings.speed.signBottom}
          </Text>
          <Text style={styles.signNumber} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {limit}
          </Text>
        </View>
      ) : null}
      {speed !== null ? (
        <View
          style={[
            styles.speed,
            {
              // The strong red: the unit under the number is small text.
              backgroundColor: over ? colors.alertStrong : colors.surface,
              borderColor: over ? colors.alertStrong : colors.border,
              borderRadius: radius.md,
              paddingHorizontal: spacing.xs,
            },
          ]}
          testID={over ? 'current-speed-over' : 'current-speed'}
        >
          <Text
            style={[styles.speedNumber, { color: over ? colors.onAlert : colors.text }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {speed}
          </Text>
          <Text
            style={[typography.caption, { color: over ? colors.onAlert : colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {unit}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const shadow = {
  shadowColor: '#000000',
  shadowOpacity: 0.25,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
  elevation: 4,
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  sign: {
    ...shadow,
    backgroundColor: '#FFFFFF',
    borderColor: '#000000',
    borderWidth: 2.5,
    borderRadius: 6,
    minWidth: 58,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 2,
    alignItems: 'center',
  },
  signWord: {
    color: '#000000',
    fontSize: 11,
    lineHeight: 12,
    fontFamily: fonts.bold,
    letterSpacing: 0.3,
  },
  signNumber: { color: '#000000', fontSize: 30, lineHeight: 34, fontFamily: fonts.extrabold },
  speed: {
    ...shadow,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 58,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedNumber: { fontSize: 26, lineHeight: 30, fontFamily: fonts.extrabold },
});
