import type { Units } from '@sightroute/core';
import { StyleSheet, Text, View } from 'react-native';

import { drivingStrings } from '../i18n/driving';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { NORMAL_GUIDANCE, type GuidanceSizes, type TextSize } from './guidanceSizes';
import type { SpeedReadout } from './speedReadout';

export interface SpeedLimitSignProps {
  readout: SpeedReadout;
  units: Units;
  /**
   * Text and box sizes (Settings → Accessibility → Extra-large guidance text). Their caps on the
   * system text size keep the sign from covering too much of the map.
   */
  sizes?: GuidanceSizes['speed'];
  /** The speed under the sign instead of beside it (a narrow CarPlay map). */
  stacked?: boolean;
}

/** A Text's size props for a role. */
function sized(t: TextSize) {
  return {
    style: { fontSize: t.fontSize, lineHeight: t.lineHeight },
    maxFontSizeMultiplier: t.maxFontSizeMultiplier,
  };
}

/**
 * A US-style speed limit sign (white, black border, "SPEED LIMIT" over the number) with the
 * driver's speed beside it. The sign shows only where the limit is known; the speed only with a
 * valid GPS speed. Over the limit by the chosen threshold, the speed turns red, and the label
 * says so too, since colour alone is not enough.
 *
 * One accessible element with a summary label. Not a live region: it changes every second.
 */
export function SpeedLimitSign({
  readout,
  units,
  sizes = NORMAL_GUIDANCE.speed,
  stacked = false,
}: SpeedLimitSignProps) {
  const { colors, spacing, radius } = useTheme();
  const word = sized(sizes.signWord);
  const number = sized(sizes.signNumber);
  const speedNumber = sized(sizes.number);
  const unitText = sized(sizes.unit);
  const { limit, speed, over } = readout;
  if (limit === null && speed === null) return null;
  const unit = drivingStrings.speed.unit[units];

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={drivingStrings.speed.label(limit, speed, unit, over)}
      style={[stacked ? styles.column : styles.row, { gap: spacing.xs }]}
      testID="speed-readout"
    >
      {limit !== null ? (
        <View style={[styles.sign, { minWidth: sizes.signMinWidth }]} testID="speed-limit-sign">
          <Text
            style={[styles.signWord, word.style]}
            maxFontSizeMultiplier={word.maxFontSizeMultiplier}
          >
            {drivingStrings.speed.signTop}
          </Text>
          <Text
            style={[styles.signWord, word.style]}
            maxFontSizeMultiplier={word.maxFontSizeMultiplier}
          >
            {drivingStrings.speed.signBottom}
          </Text>
          <Text
            style={[styles.signNumber, number.style]}
            maxFontSizeMultiplier={number.maxFontSizeMultiplier}
            testID="speed-limit-number"
          >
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
              minWidth: sizes.boxMin,
              minHeight: sizes.boxMin,
            },
          ]}
          testID={over ? 'current-speed-over' : 'current-speed'}
        >
          <Text
            style={[
              styles.speedNumber,
              speedNumber.style,
              { color: over ? colors.onAlert : colors.text },
            ]}
            maxFontSizeMultiplier={speedNumber.maxFontSizeMultiplier}
            testID="current-speed-number"
          >
            {speed}
          </Text>
          <Text
            style={[
              styles.unit,
              unitText.style,
              { color: over ? colors.onAlert : colors.textSecondary },
            ]}
            maxFontSizeMultiplier={unitText.maxFontSizeMultiplier}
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
  column: { flexDirection: 'column', alignItems: 'flex-start' },
  sign: {
    ...shadow,
    backgroundColor: '#FFFFFF',
    borderColor: '#000000',
    borderWidth: 2.5,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 2,
    alignItems: 'center',
  },
  signWord: {
    color: '#000000',
    fontFamily: fonts.bold,
    letterSpacing: 0.3,
  },
  signNumber: { color: '#000000', fontFamily: fonts.extrabold },
  speed: {
    ...shadow,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedNumber: { fontFamily: fonts.extrabold },
  unit: { fontFamily: fonts.regular },
});
