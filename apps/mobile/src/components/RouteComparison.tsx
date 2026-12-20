import { CAMERA_TYPES, formatDuration } from '@sightroute/core';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { routingStrings } from '../i18n/routing';
import type { RouteComparison as Comparison, RouteOption } from '../routing/compare';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { Button } from './Button';

const t = routingStrings.compare;

/** What VoiceOver reads for an option: the line from the spec, then the count of each type. */
function optionLabel(name: string, option: RouteOption, privacy: boolean): string {
  const duration = formatDuration(option.route.durationSeconds);
  if (!option.cameras) return t.optionNoCameras(name, duration);
  const line = t.option(name, duration, option.cameras.count, option.extraMinutes, privacy);
  const types = t.byType(option.cameras.byType);
  return types ? `${line}, ${types}` : line;
}

function OptionCard({
  kind,
  option,
  selected,
  onPress,
}: {
  kind: 'fastest' | 'privacy';
  option: RouteOption;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  const privacy = kind === 'privacy';
  const name = privacy ? t.privacy : t.fastest;
  const cameras = option.cameras;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={optionLabel(name, option, privacy)}
      accessibilityHint={selected ? undefined : t.selectHint}
      accessibilityState={{ checked: selected }}
      testID={`compare-${kind}`}
      style={({ pressed }) => [
        styles.option,
        {
          minHeight: minTouchTarget,
          borderRadius: radius.md,
          padding: spacing.xs + spacing.xxs,
          gap: spacing.xxs,
          backgroundColor: pressed ? colors.surfaceRaised : colors.surface,
          borderColor: selected ? colors.accent : colors.border,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
          margin: selected ? 0 : 2 - StyleSheet.hairlineWidth,
        },
      ]}
    >
      <Text
        style={[
          typography.overline,
          styles.upper,
          { color: privacy ? colors.accentText : colors.textSecondary },
        ]}
      >
        {name}
      </Text>
      <Text style={[typography.title, { color: colors.text }]}>
        {formatDuration(option.route.durationSeconds)}
      </Text>
      {cameras ? (
        <View style={[styles.row, { gap: spacing.xs }]}>
          {cameras.count === 0 ? (
            <Text style={[typography.caption, styles.strong, { color: colors.text }]}>
              {routingStrings.route.cameras(0)}
            </Text>
          ) : (
            CAMERA_TYPES.filter((type) => cameras.byType[type] > 0).map((type) => (
              <View key={type} style={[styles.row, { gap: 3 }]}>
                <View style={[styles.dot, { backgroundColor: colors.camera[type] }]} />
                <Text style={[typography.caption, styles.strong, { color: colors.text }]}>
                  {cameras.byType[type]}
                </Text>
              </View>
            ))
          )}
        </View>
      ) : null}
      {privacy ? (
        <Text style={[typography.caption, { color: colors.textSecondary }]}>
          {t.extra(option.extraMinutes)}
        </Text>
      ) : null}
    </Pressable>
  );
}

export interface RouteComparisonProps {
  comparison: Comparison;
  selectedId: string | undefined;
  onSelect: (routeId: string) => void;
  /** Offered when the plan has only the fastest route: plans the Privacy route on request. */
  onCompare?: () => void;
  /** The Privacy route is being planned. */
  comparing?: boolean;
  /** Planning the Privacy route failed: says so above the Compare button. */
  failed?: boolean;
}

/**
 * The fastest route and the Privacy route side by side: time, cameras of each alert type and
 * the minutes the Privacy route adds. Either can be picked before Go. With only the fastest
 * route planned, offers a one-tap comparison instead of the Privacy side.
 */
export function RouteComparison({
  comparison,
  selectedId,
  onSelect,
  onCompare,
  comparing = false,
  failed = false,
}: RouteComparisonProps) {
  const { colors, spacing, typography } = useTheme();
  const { fastest, privacy, samePrivacy } = comparison;

  return (
    <View style={{ gap: spacing.xs }} testID="route-comparison">
      <View accessibilityRole="radiogroup" style={[styles.pair, { gap: spacing.xs }]}>
        <OptionCard
          kind="fastest"
          option={fastest}
          selected={selectedId === fastest.route.id}
          onPress={() => onSelect(fastest.route.id)}
        />
        {privacy ? (
          <OptionCard
            kind="privacy"
            option={privacy}
            selected={selectedId === privacy.route.id}
            onPress={() => onSelect(privacy.route.id)}
          />
        ) : null}
      </View>
      {failed ? (
        <Text
          accessibilityRole="alert"
          style={[typography.caption, { color: colors.textSecondary }]}
        >
          {t.compareFailed}
        </Text>
      ) : null}
      {samePrivacy ? (
        <Text style={[typography.caption, { color: colors.textSecondary }]}>{t.samePrivacy}</Text>
      ) : null}
      {comparing ? (
        <View
          style={[styles.row, { gap: spacing.xs }]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t.comparing}
          accessibilityState={{ busy: true }}
        >
          <ActivityIndicator color={colors.accentText} />
          <Text style={[typography.body, { color: colors.textSecondary }]}>{t.comparing}</Text>
        </View>
      ) : !privacy && !samePrivacy && onCompare ? (
        <Button
          label={t.compareButton}
          variant="secondary"
          accessibilityHint={t.compareHint}
          onPress={onCompare}
          testID="route-compare"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', alignItems: 'stretch' },
  option: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  upper: { textTransform: 'uppercase' },
  strong: { fontFamily: fonts.semibold },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
