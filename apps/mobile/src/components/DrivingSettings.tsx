import { SPEEDING_THRESHOLDS, speedingThresholdIn } from '@sightroute/core';
import { router } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { drivingStrings } from '../i18n/driving';
import { PUCK_IMAGE_NAMES, PUCK_IMAGES } from '../map/puckImages';
import { PUCK_STYLES, useSettings, type PuckStyle } from '../state/settings';
import { palette } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { Card } from './Card';
import { ListRow } from './ListRow';
import { Segmented } from './Segmented';
import { Toggle } from './Toggle';

const TILE_ICON = 40;

/** The marker a tile shows: the vehicle image, or the dot drawn as on the map. */
function PuckPreview({ style }: { style: PuckStyle }) {
  // The look's accent, as on the map: blue in Daylight, teal in Night drive.
  const { accent } = useTheme().colors;
  if (style === 'dot') {
    return (
      <View style={[styles.dotHalo, { backgroundColor: `${accent}40` }]}>
        <View style={[styles.dot, { backgroundColor: accent }]} />
      </View>
    );
  }
  const source = PUCK_IMAGES[PUCK_IMAGE_NAMES[style]];
  return <Image source={source} style={styles.icon} accessibilityIgnoresInvertColors />;
}

/** "Your vehicle on the map": one choice from six tiles, as radio buttons. */
function PuckPicker({ value, onChange }: { value: PuckStyle; onChange: (v: PuckStyle) => void }) {
  const { colors, spacing, radius, typography, minTouchTarget } = useTheme();
  const t = drivingStrings.settings;
  return (
    <View style={{ gap: spacing.xs, padding: spacing.sm }}>
      <View>
        <Text style={[typography.body, { color: colors.text }]}>{t.vehicle}</Text>
        <Text style={[typography.caption, { color: colors.textSecondary }]}>{t.vehicleHint}</Text>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t.vehicle}
        style={[styles.grid, { gap: spacing.xs }]}
      >
        {PUCK_STYLES.map((style) => {
          const selected = style === value;
          return (
            <Pressable
              key={style}
              onPress={() => onChange(style)}
              accessibilityRole="radio"
              accessibilityLabel={t.puckNames[style]}
              accessibilityState={{ selected, checked: selected }}
              testID={`puck-${style}`}
              style={({ pressed }) => [
                styles.tile,
                {
                  minHeight: minTouchTarget + TILE_ICON / 2,
                  minWidth: minTouchTarget * 2,
                  borderRadius: radius.md,
                  padding: spacing.xs,
                  gap: spacing.xxs,
                  backgroundColor: pressed ? colors.surfaceRaised : colors.background,
                  borderColor: selected ? colors.accent : colors.border,
                  borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
                },
              ]}
            >
              <PuckPreview style={style} />
              <Text style={[typography.caption, { color: colors.text }]} numberOfLines={2}>
                {t.puckNames[style]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Settings → Driving: the vehicle marker and the speed limit sign. Saved on this device only. */
export function DrivingSettings() {
  const t = drivingStrings.settings;
  const units = useSettings((s) => s.units);
  const puckStyle = useSettings((s) => s.puckStyle);
  const showSpeedLimit = useSettings((s) => s.showSpeedLimit);
  const speedingThreshold = useSettings((s) => s.speedingThreshold);
  const speedingChime = useSettings((s) => s.speedingChime);
  const set = useSettings((s) => s.set);

  return (
    <Card title={t.section} flush>
      <PuckPicker value={puckStyle} onChange={(v) => set({ puckStyle: v })} />
      <Toggle
        label={t.speedLimit}
        description={t.speedLimitHint}
        value={showSpeedLimit}
        onValueChange={(v) => set({ showSpeedLimit: v })}
        divider
        testID="setting-speed-limit"
      />
      {showSpeedLimit ? (
        <>
          <Segmented
            label={t.warnOver}
            description={t.warnOverHint}
            options={SPEEDING_THRESHOLDS.map((value) => ({
              value,
              label: t.warnOverOption(speedingThresholdIn(value, units), units),
            }))}
            value={speedingThreshold}
            onChange={(v) => set({ speedingThreshold: v })}
            divider
            testID="setting-warn-over"
          />
          <Toggle
            label={t.chime}
            description={t.chimeHint}
            value={speedingChime}
            onValueChange={(v) => set({ speedingChime: v })}
            divider
            testID="setting-speeding-chime"
          />
          <ListRow
            title={t.offlineLimits}
            subtitle={t.offlineLimitsHint}
            onPress={() => router.push('/offline-speed-limits')}
            divider
            testID="setting-offline-limits"
          />
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { alignItems: 'center', justifyContent: 'center', flexGrow: 1, flexBasis: '30%' },
  icon: { width: TILE_ICON, height: TILE_ICON },
  dotHalo: {
    width: TILE_ICON,
    height: TILE_ICON,
    borderRadius: TILE_ICON / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderColor: palette.white,
    borderWidth: 3,
  },
});
