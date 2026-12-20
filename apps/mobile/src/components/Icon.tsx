import type { CameraType } from '@sightroute/core';
import type { ReactElement } from 'react';
import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';

/**
 * Simple 24×24 line icons drawn for Sightroute. Icons are decorative: the
 * control that holds one carries the accessibility label.
 */
const glyphs = {
  search: (
    <>
      <Circle cx={11} cy={11} r={7} />
      <Line x1={16.2} y1={16.2} x2={21} y2={21} />
    </>
  ),
  layers: (
    <>
      <Polygon points="12,3 21,8 12,13 3,8" />
      <Polyline points="3,12.5 12,17.5 21,12.5" />
      <Polyline points="3,16.5 12,21.5 21,16.5" />
    </>
  ),
  locate: (
    <>
      <Circle cx={12} cy={12} r={7} />
      <Circle cx={12} cy={12} r={2.5} />
      <Line x1={12} y1={2} x2={12} y2={5} />
      <Line x1={12} y1={19} x2={12} y2={22} />
      <Line x1={2} y1={12} x2={5} y2={12} />
      <Line x1={19} y1={12} x2={22} y2={12} />
    </>
  ),
  settings: (
    <>
      <Line x1={4} y1={6} x2={20} y2={6} />
      <Line x1={4} y1={12} x2={20} y2={12} />
      <Line x1={4} y1={18} x2={20} y2={18} />
      <Circle cx={9} cy={6} r={2.2} />
      <Circle cx={15} cy={12} r={2.2} />
      <Circle cx={8} cy={18} r={2.2} />
    </>
  ),
  info: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Line x1={12} y1={11} x2={12} y2={16.5} />
      <Line x1={12} y1={7.5} x2={12} y2={7.6} />
    </>
  ),
  close: (
    <>
      <Line x1={6} y1={6} x2={18} y2={18} />
      <Line x1={18} y1={6} x2={6} y2={18} />
    </>
  ),
  'chevron-right': <Polyline points="9,6 15,12 9,18" />,
  'chevron-left': <Polyline points="15,6 9,12 15,18" />,
  'chevron-down': <Polyline points="6,9 12,15 18,9" />,
  'chevron-up': <Polyline points="6,15 12,9 18,15" />,
  'camera-alpr': (
    <>
      <Rect x={2.5} y={7} width={13.5} height={10} rx={2} />
      <Polygon points="16,10.5 21.5,8 21.5,16 16,13.5" />
      <Line x1={6} y1={12} x2={12.5} y2={12} />
    </>
  ),
  'camera-speed': (
    <>
      <Path d="M4 17a8 8 0 1 1 16 0" />
      <Line x1={12} y1={17} x2={16} y2={11} />
      <Line x1={3} y1={20} x2={21} y2={20} />
    </>
  ),
  'camera-red-light': (
    <>
      <Rect x={8} y={2.5} width={8} height={19} rx={3} />
      <Circle cx={12} cy={7} r={1.6} />
      <Circle cx={12} cy={12} r={1.6} />
      <Circle cx={12} cy={17} r={1.6} />
    </>
  ),
  volume: (
    <>
      <Polygon points="4,9.5 8,9.5 13,5 13,19 8,14.5 4,14.5" />
      <Path d="M16.5 9a4.5 4.5 0 0 1 0 6" />
      <Path d="M19 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  'volume-off': (
    <>
      <Polygon points="4,9.5 8,9.5 13,5 13,19 8,14.5 4,14.5" />
      <Line x1={16.5} y1={9.5} x2={21.5} y2={14.5} />
      <Line x1={21.5} y1={9.5} x2={16.5} y2={14.5} />
    </>
  ),
  drive: (
    <>
      <Path d="M3.5 13.5 5.6 7.6A2 2 0 0 1 7.5 6.3h9a2 2 0 0 1 1.9 1.3l2.1 5.9" />
      <Rect x={3} y={13.5} width={18} height={5} rx={1.5} />
      <Line x1={5.5} y1={18.5} x2={5.5} y2={20.5} />
      <Line x1={18.5} y1={18.5} x2={18.5} y2={20.5} />
      <Circle cx={7.5} cy={16} r={0.8} />
      <Circle cx={16.5} cy={16} r={0.8} />
    </>
  ),
  external: (
    <>
      <Polyline points="14,4 20,4 20,10" />
      <Line x1={20} y1={4} x2={11} y2={13} />
      <Path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </>
  ),
  pin: (
    <>
      <Path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" />
      <Circle cx={12} cy={10} r={2.4} />
    </>
  ),
  check: <Polyline points="5,12.5 10,17.5 19,7" />,
  share: (
    <>
      <Polyline points="8,7 12,3 16,7" />
      <Line x1={12} y1={3} x2={12} y2={15} />
      <Path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof glyphs;

/** The icon for each camera type. */
export const cameraIconName: Record<CameraType, IconName> = {
  alpr: 'camera-alpr',
  speed: 'camera-speed',
  red_light: 'camera-red-light',
};

export interface IconProps {
  name: IconName;
  color: string;
  /** Width and height in points. Default 24. */
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, color, size = 24, strokeWidth = 2 }: IconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {glyphs[name]}
    </Svg>
  );
}
