import type { CameraType } from '@sightroute/core';

/**
 * Shape-coded camera pins (Settings → Accessibility): each camera type gets its own outline as
 * well as its color, so types can be told apart without color. The same geometry draws the map
 * pins (PNGs in assets/pins, made by `node brand/source/build-pins.mjs` and
 * `node scripts/render-icons.mjs --pins`) and the badges in lists, sheets and alerts. Keep it in
 * step with brand/pins/shapes.json; a test checks.
 *
 * - plate reader: a rounded square (stays square at the smallest pin, where a hexagon blurs into
 *   a circle);
 * - speed: a circle, the round pin;
 * - red light: a diamond (furthest from the other two, and it fits the tall traffic-light glyph).
 */
export type PinShapeName = 'roundedSquare' | 'circle' | 'diamond';

/** A circle, or a rounded square of half-side `half` turned by `rotate` degrees. */
export type PinOutline =
  { kind: 'circle'; r: number } | { kind: 'rect'; half: number; rx: number; rotate: number };

export interface PinShape {
  shape: PinShapeName;
  /** The body, in the type color. */
  inner: PinOutline;
  /** The ring around it. */
  outer: PinOutline;
}

/** The pin image's box, in points at icon-size 1. */
export const PIN_BOX = 44;
/** Ring width, the round pin's circle-stroke-width. */
export const PIN_RING = 2.5;

export const PIN_SHAPES: Record<CameraType, PinShape> = {
  alpr: {
    shape: 'roundedSquare',
    inner: { kind: 'rect', half: 12.5, rx: 3.5, rotate: 0 },
    outer: { kind: 'rect', half: 15, rx: 6, rotate: 0 },
  },
  speed: {
    shape: 'circle',
    inner: { kind: 'circle', r: 14 },
    outer: { kind: 'circle', r: 16.5 },
  },
  red_light: {
    shape: 'diamond',
    inner: { kind: 'rect', half: 11.3, rx: 3, rotate: 45 },
    outer: { kind: 'rect', half: 13.8, rx: 5.5, rotate: 45 },
  },
};

/**
 * How far the outline reaches from its centre along a direction (degrees from the x axis; by
 * default the furthest point), ignoring corner rounding.
 */
export function pinReach(outline: PinOutline, direction?: number): number {
  if (outline.kind === 'circle') return outline.r;
  const angle = direction === undefined ? 45 + outline.rotate : direction;
  const rel = (((angle - outline.rotate) % 90) + 90) % 90;
  const rad = (Math.min(rel, 90 - rel) * Math.PI) / 180;
  return outline.half / Math.cos(rad);
}

/** The name the map's pin image for a type and look is registered under. */
export function pinImageName(type: CameraType, scheme: 'light' | 'dark'): string {
  return `pin-${type}-${scheme}`;
}
