import {
  formatDistance,
  formatDuration,
  type CameraType,
  type DegradedReason,
  type PlannedRoutes,
  type RoadAvoid,
  type ScoredRoute,
  type Units,
} from '@sightroute/core';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatLocale } from '../i18n/language';
import { routingStrings } from '../i18n/routing';
import { CameraTypeBadge } from './CameraTypeBadge';
import { extraMinutes, fastestRoute, type RouteCameraSummary } from '../routing/cameraSummary';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

const t = routingStrings.route;

export interface RouteCardProps {
  route: ScoredRoute;
  plan: PlannedRoutes;
  /**
   * Cameras of every alert type on this route (the planner counts only the avoided types).
   * `null` when the camera data couldn't be loaded: the card then makes no camera claims.
   */
  cameras: RouteCameraSummary | null;
  units: Units;
  /** Road features the plan avoided (Settings → Route options); noted on the card. */
  roadAvoids?: readonly RoadAvoid[];
  selected: boolean;
  onPress?: () => void;
  /** Departure time for the arrival clock. Defaults to now. */
  now?: Date;
  testID?: string;
}

/** "5:42 PM" (or "5:42 p.m." in Spanish): the arrival clock, in 12-hour US style. */
export function formatClock(date: Date): string {
  return date.toLocaleTimeString(formatLocale(), { hour: 'numeric', minute: '2-digit' });
}

/** What the card says under "Couldn't finish finding a Privacy route", by why the search stopped. */
function degradedBody(reason: DegradedReason | undefined): string {
  if (reason === 'rate_limited') return t.degradedBodyRateLimited;
  if (reason === 'network') return t.degradedBodyNetwork;
  return t.degradedBody;
}

/** The lines a route card shows, worked out without rendering (also used for its spoken label). */
export function routeCardCopy(
  route: ScoredRoute,
  plan: PlannedRoutes,
  cameras: RouteCameraSummary | null,
  units: Units,
  now: Date,
  roadAvoids: readonly RoadAvoid[] = [],
) {
  const fastest = fastestRoute(plan);
  const recommended = route.id === plan.recommendedId;
  // Without camera data the plan knows nothing about cameras, so it claims nothing about them.
  const privacyPick = cameras !== null && plan.mode === 'privacy' && recommended;
  // The search around cameras stopped early: the planner's "can't be avoided" count may be too
  // high, so say what happened instead of making that claim.
  const degraded = recommended && plan.degraded === true;
  return {
    duration: formatDuration(route.durationSeconds),
    distance: formatDistance(route.distanceMeters, units),
    arrive: t.arrive(formatClock(new Date(now.getTime() + route.durationSeconds * 1000))),
    cameras: cameras ? t.cameras(cameras.count) : t.camerasUnknown,
    privacyBadge: privacyPick ? t.recommendedPrivacy : undefined,
    fastestBadge: fastest?.id === route.id ? t.fastest : undefined,
    avoids:
      privacyPick && plan.avoidedCount > 0 && plan.baselineCameraCount > 0
        ? t.avoids(plan.avoidedCount, plan.baselineCameraCount, extraMinutes(route, fastest))
        : undefined,
    unavoidable:
      privacyPick && !degraded && plan.unavoidableCount > 0
        ? t.unavoidable(plan.unavoidableCount)
        : undefined,
    degraded: degraded
      ? { title: t.degradedTitle, body: degradedBody(plan.degradedReason) }
      : undefined,
    avoiding: roadAvoids.length > 0 ? t.avoiding(roadAvoids) : undefined,
  };
}

function TypeDots({ types }: { types: CameraType[] }) {
  if (types.length === 0) return null;
  return (
    <View style={styles.dots}>
      {types.map((type) => (
        <CameraTypeBadge key={type} type={type} size={8} variant="mark" />
      ))}
    </View>
  );
}

/**
 * One route in the preview: time, distance, arrival clock and the cameras on it. With Privacy
 * route on, the recommended route also says how many cameras it goes around and at what cost,
 * and how many can't be avoided.
 */
export function RouteCard({
  route,
  plan,
  cameras,
  units,
  roadAvoids,
  selected,
  onPress,
  now,
  testID,
}: RouteCardProps) {
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  const copy = routeCardCopy(route, plan, cameras, units, now ?? new Date(), roadAvoids);
  const label = t.cardLabel([
    copy.privacyBadge ?? '',
    copy.fastestBadge ?? '',
    copy.duration,
    copy.distance,
    copy.arrive,
    copy.avoiding ?? '',
    copy.cameras,
    copy.avoids ?? '',
    copy.unavoidable ?? '',
    copy.degraded?.title ?? '',
    copy.degraded?.body ?? '',
  ]);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityHint={selected ? undefined : t.selectHint}
      accessibilityState={{ checked: selected }}
      testID={testID}
      style={({ pressed }) => [
        styles.card,
        {
          minHeight: minTouchTarget,
          borderRadius: radius.md,
          padding: spacing.sm,
          gap: spacing.xxs,
          backgroundColor: pressed ? colors.surfaceRaised : colors.surface,
          borderColor: selected ? colors.accent : colors.border,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
          // Keep the content still when the border thickens.
          margin: selected ? 0 : 2 - StyleSheet.hairlineWidth,
        },
      ]}
    >
      {copy.privacyBadge || copy.fastestBadge ? (
        <View style={[styles.row, { gap: spacing.xs }]}>
          {copy.privacyBadge ? (
            <Text style={[typography.overline, styles.upper, { color: colors.accentText }]}>
              {copy.privacyBadge}
            </Text>
          ) : null}
          {copy.fastestBadge ? (
            <Text style={[typography.overline, styles.upper, { color: colors.textSecondary }]}>
              {copy.fastestBadge}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.row, styles.between, { gap: spacing.sm }]}>
        <Text style={[typography.title, { color: colors.text }]}>{copy.duration}</Text>
        <View
          style={[
            styles.chip,
            {
              gap: spacing.xs,
              paddingHorizontal: spacing.xs + spacing.xxs,
              borderRadius: radius.pill,
            },
            { backgroundColor: colors.surfaceRaised },
          ]}
        >
          <TypeDots types={cameras?.types ?? []} />
          <Text style={[typography.caption, styles.strong, { color: colors.text }]}>
            {copy.cameras}
          </Text>
        </View>
      </View>

      <Text style={[typography.body, { color: colors.textSecondary }]}>
        {copy.distance} · {copy.arrive}
      </Text>
      {copy.avoiding ? (
        <Text style={[typography.caption, { color: colors.textSecondary }]}>{copy.avoiding}</Text>
      ) : null}

      {copy.avoids ? (
        <Text style={[typography.bodyStrong, { color: colors.accentText }]}>{copy.avoids}</Text>
      ) : null}
      {copy.unavoidable ? (
        <Text style={[typography.caption, { color: colors.textSecondary }]}>
          {copy.unavoidable}
        </Text>
      ) : null}
      {copy.degraded ? (
        <View style={{ gap: spacing.xxs }} testID={testID ? `${testID}-degraded` : undefined}>
          <Text style={[typography.bodyStrong, { color: colors.text }]}>{copy.degraded.title}</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            {copy.degraded.body}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {},
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  between: { justifyContent: 'space-between', flexWrap: 'nowrap' },
  upper: { textTransform: 'uppercase' },
  strong: { fontFamily: fonts.semibold },
  chip: { flexDirection: 'row', alignItems: 'center', minHeight: 32, flexShrink: 1 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
