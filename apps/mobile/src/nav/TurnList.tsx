import { formatDistance, type Route, type RouteProgress, type Units } from '@sightroute/core';

import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { navStrings } from '../i18n/nav';
import { useTheme } from '../theme/useTheme';
import { ManeuverIcon } from './ManeuverIcon';
import { bannerManeuver } from './guidance';

export interface TurnListProps {
  route: Route;
  progress?: RouteProgress;
  units: Units;
  /** How many upcoming turns to list. Default 12. */
  limit?: number;
  /** The trip's stops, so an arrival at one is listed as that stop (see `bannerManeuver`). */
  tripStops?: readonly { name: string }[];
}

export interface UpcomingTurn {
  index: number;
  /** Distance from the driver to the start of this maneuver, along the route, in meters. */
  distanceMeters: number;
}

/** The maneuvers still ahead, with the distance to each from the current position. */
export function upcomingTurns(
  route: Route,
  progress: RouteProgress | undefined,
  limit: number,
): UpcomingTurn[] {
  const first = progress
    ? Math.max(progress.maneuverIndex, 0)
    : Math.min(1, route.maneuvers.length - 1);
  const turns: UpcomingTurn[] = [];
  let distance = progress?.distanceToManeuverMeters ?? route.maneuvers[0]?.lengthMeters ?? 0;
  for (let i = Math.max(first, 0); i < route.maneuvers.length && turns.length < limit; i++) {
    turns.push({ index: i, distanceMeters: distance });
    distance += route.maneuvers[i]!.lengthMeters;
  }
  return turns;
}

/** The list of upcoming turns shown in the side panel on wide and unfolded screens. */
export function TurnList({ route, progress, units, limit = 12, tripStops }: TurnListProps) {
  const { colors, spacing, typography } = useTheme();
  const turns = useMemo(() => upcomingTurns(route, progress, limit), [route, progress, limit]);

  return (
    <View style={styles.fill} testID="turn-list">
      <Text
        accessibilityRole="header"
        style={[
          typography.overline,
          { color: colors.textSecondary, paddingHorizontal: spacing.sm, paddingBottom: spacing.xs },
        ]}
      >
        {navStrings.turnList.title.toUpperCase()}
      </Text>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.sm, paddingBottom: spacing.sm }}
      >
        {turns.length === 0 ? (
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {navStrings.turnList.empty}
          </Text>
        ) : null}
        {turns.map(({ index, distanceMeters }, row) => {
          const maneuver = bannerManeuver(route, index, tripStops)!;
          const distance = formatDistance(distanceMeters, units);
          return (
            <View
              key={index}
              accessible
              accessibilityLabel={`${distance}, ${maneuver.instruction}`}
              style={[
                styles.row,
                {
                  gap: spacing.sm,
                  paddingVertical: spacing.xs,
                  borderTopColor: colors.border,
                  borderTopWidth: row === 0 ? 0 : StyleSheet.hairlineWidth,
                },
              ]}
            >
              <ManeuverIcon
                type={maneuver.type}
                color={row === 0 ? colors.accentText : colors.text}
                size={32}
              />
              <View style={styles.fill}>
                <Text style={[typography.bodyStrong, { color: colors.text }]}>
                  {maneuver.instruction}
                </Text>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  {distance}
                </Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
});
