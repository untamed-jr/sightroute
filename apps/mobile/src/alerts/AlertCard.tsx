import { formatDistance, type Units } from '@sightroute/core';
import { useEffect, useMemo } from 'react';
import { AccessibilityInfo, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import { CameraTypeBadge } from '../components/CameraTypeBadge';
import { Icon } from '../components/Icon';
import { navStrings } from '../i18n/nav';
import { spokenDistance } from '../i18n/spoken';
import { NORMAL_GUIDANCE, type GuidanceSizes } from '../nav/guidanceSizes';
import { useSettings } from '../state/settings';
import { fonts } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import type { ActiveAlert } from './useCameraAlerts';

export interface AlertCardProps {
  alert: ActiveAlert;
  units: Units;
  onDismiss: () => void;
  /** Text and icon sizes (Settings → Accessibility → Extra-large guidance text). */
  sizes?: GuidanceSizes['alert'];
}

/** A swipe this far in any direction dismisses the card. */
const SWIPE_DISMISS_POINTS = 36;

/**
 * The camera alert: a big card in the camera type's color with its icon, name and a distance
 * that counts down as the driver approaches. Tap or swipe to dismiss. Screen readers hear the
 * alert when it appears.
 */
export function AlertCard({
  alert,
  units,
  onDismiss,
  sizes = NORMAL_GUIDANCE.alert,
}: AlertCardProps) {
  const { colors, radius, spacing } = useTheme();
  const { camera, distanceMeters } = alert;
  const name = navStrings.cameraNames[camera.type];
  // The theme's ink for this camera color; the card's text is all "large text" (bold, 19 pt and
  // up) for WCAG AA.
  const ink = colors.onCamera[camera.type];
  // Shape-coded pins: the icon sits inside the type's outline, so it is drawn smaller.
  const shaped = useSettings((s) => s.shapedCameraPins);

  // Announce once per camera, with the distance at that moment.
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      navStrings.cameraAhead(name, spokenDistance(distanceMeters, units)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera.id]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8,
        onPanResponderRelease: (_e, g) => {
          if (Math.hypot(g.dx, g.dy) >= SWIPE_DISMISS_POINTS) onDismiss();
        },
      }),
    [onDismiss],
  );

  return (
    <View {...pan.panHandlers} testID="alert-card">
      <Pressable
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel={`${navStrings.cameraAhead(name, spokenDistance(distanceMeters, units))}. ${navStrings.alertCard.dismissLabel}`}
        accessibilityHint={navStrings.alertCard.dismissHint}
        style={({ pressed }) => [
          styles.card,
          {
            backgroundColor: colors.camera[camera.type],
            borderRadius: radius.md,
            padding: spacing.sm,
            gap: spacing.sm,
            minHeight: sizes.minHeight,
            opacity: pressed ? 0.9 : 1,
          },
        ]}
      >
        <CameraTypeBadge
          type={camera.type}
          variant="outline"
          color={ink}
          size={sizes.icon}
          iconSize={shaped ? sizes.shapedIcon : sizes.icon}
          strokeWidth={1.9}
        />
        <View style={styles.text}>
          <Text
            style={[styles.distance, textStyle(sizes.distance), { color: ink }]}
            maxFontSizeMultiplier={sizes.distance.maxFontSizeMultiplier}
            testID="alert-distance"
          >
            {formatDistance(distanceMeters, units)}
          </Text>
          <Text
            style={[styles.name, textStyle(sizes.name), { color: ink }]}
            maxFontSizeMultiplier={sizes.name.maxFontSizeMultiplier}
            numberOfLines={sizes.nameLines}
            testID="alert-name"
          >
            {name} {navStrings.alertCard.ahead}
          </Text>
        </View>
        <Icon name="close" color={ink} size={24} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  text: { flex: 1 },
  distance: { fontFamily: fonts.extrabold },
  name: { fontFamily: fonts.bold },
});

function textStyle({ fontSize, lineHeight }: { fontSize: number; lineHeight: number }) {
  return { fontSize, lineHeight };
}
