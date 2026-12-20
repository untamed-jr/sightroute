import type { CameraType } from '@sightroute/core';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';

import { PIN_SHAPES, type PinOutline } from '../map/pinShapes';
import { useSettings } from '../state/settings';
import { useTheme } from '../theme/useTheme';
import { Icon, cameraIconName } from './Icon';

export interface CameraTypeBadgeProps {
  type: CameraType;
  /** Width and height in points. */
  size: number;
  /** The type icon's size. Default about half of `size`; ignored by `mark`. */
  iconSize?: number;
  /**
   * - filled: the type color with its icon in `onCamera` (lists, the details sheet);
   * - outline: the icon in `color`, outlined by the type's shape when shapes are on (the alert
   *   card, which is already the type color);
   * - mark: a small dot or shape in the type color with no icon (route cards).
   */
  variant?: 'filled' | 'outline' | 'mark';
  /** Icon and outline color for `outline`. */
  color?: string;
  /** Icon stroke width. */
  strokeWidth?: number;
  testID?: string;
}

/** The shapes' drawing box: the pin box less its empty margin, so shapes fill the badge. */
const VIEWBOX = '2 2 40 40';
const CENTRE = 22;
/** The ring in viewBox units, as on the map pin. */
const RING = 2.5;

function ShapePath({ outline, ...paint }: { outline: PinOutline; [key: string]: unknown }) {
  if (outline.kind === 'circle') return <Circle cx={CENTRE} cy={CENTRE} r={outline.r} {...paint} />;
  const side = outline.half * 2;
  return (
    <Rect
      x={CENTRE - outline.half}
      y={CENTRE - outline.half}
      width={side}
      height={side}
      rx={outline.rx}
      transform={outline.rotate ? `rotate(${outline.rotate} ${CENTRE} ${CENTRE})` : undefined}
      {...paint}
    />
  );
}

/**
 * A camera type's badge outside the map. With Settings → Accessibility → Shape-coded camera pins
 * on, it takes the map pin's shape (plate reader rounded square, speed circle, red-light
 * diamond), so a type is recognisable by shape everywhere; off, it is the round badge as before.
 * Decorative: the row or card that holds it names the type.
 */
export function CameraTypeBadge({
  type,
  size,
  iconSize = Math.round(size * 0.53),
  variant = 'filled',
  color,
  strokeWidth,
  testID,
}: CameraTypeBadgeProps) {
  const { colors } = useTheme();
  const shaped = useSettings((s) => s.shapedCameraPins);
  const pin = PIN_SHAPES[type];
  const fill = colors.camera[type];
  const ink = variant === 'outline' ? (color ?? colors.onCamera[type]) : colors.onCamera[type];
  const icon =
    variant === 'mark' ? null : (
      <Icon name={cameraIconName[type]} color={ink} size={iconSize} strokeWidth={strokeWidth} />
    );

  const hidden = {
    accessible: false,
    importantForAccessibility: 'no-hide-descendants' as const,
    accessibilityElementsHidden: true,
    testID: testID ?? `camera-badge-${type}`,
  };

  if (!shaped) {
    if (variant === 'outline') return <View {...hidden}>{icon}</View>;
    return (
      <View
        {...hidden}
        style={[
          styles.centre,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: fill },
        ]}
      >
        {icon}
      </View>
    );
  }

  // A shape needs a few more points than a dot to read as one.
  const box = variant === 'mark' ? size + 4 : size;
  return (
    <View {...hidden} style={[styles.centre, { width: box, height: box }]}>
      <Svg
        width={box}
        height={box}
        viewBox={VIEWBOX}
        style={StyleSheet.absoluteFill}
        testID={`camera-shape-${pin.shape}`}
      >
        {variant === 'outline' ? (
          <ShapePath outline={pin.inner} fill="none" stroke={ink} strokeWidth={RING} />
        ) : (
          <>
            <ShapePath outline={pin.outer} fill={colors.badgeRing} />
            <ShapePath outline={pin.inner} fill={fill} />
          </>
        )}
      </Svg>
      {icon}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: 'center', justifyContent: 'center' },
});
