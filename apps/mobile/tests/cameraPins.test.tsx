import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, jest } from '@jest/globals';
import type { Camera, CameraType } from '@sightroute/core';
import { act, render, screen } from '@testing-library/react-native';

import { CameraLayer } from '../src/map/CameraLayer';
import { PIN_BOX, PIN_RING, PIN_SHAPES, pinReach } from '../src/map/pinShapes';
import { CAMERA_PIN_IMAGES, cameraLayerStyles } from '../src/map/styles';
import { useSettings } from '../src/state/settings';
import { colors, pinRingColor, type ColorScheme } from '../src/theme/tokens';
import { decodePng } from './pngHelpers';
import { evaluate } from './colorHelpers';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

type MockProps = { children?: import('react').ReactNode; id?: string; [key: string]: unknown };

jest.mock('@maplibre/maplibre-react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const keep =
    (kind: string) =>
    ({ children, ...props }: MockProps) =>
      React.createElement(
        View,
        { ...props, testID: (props.testID as string | undefined) ?? `${kind}-${props.id}` },
        children,
      );
  return {
    GeoJSONSource: keep('source'),
    Layer: keep('layer'),
    Images: (props: MockProps) => React.createElement(View, { ...props, testID: 'images' }),
  };
});

const TYPES: CameraType[] = ['alpr', 'speed', 'red_light'];
const SCHEMES: ColorScheme[] = ['light', 'dark'];
const ROOT = join(__dirname, '..', '..', '..');
const PINS = join(__dirname, '..', 'assets', 'pins');

const hex = (px: Buffer, i: number) =>
  `#${[px[i]!, px[i + 1]!, px[i + 2]!].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}`;

describe('pin shapes', () => {
  it('gives each camera type its own outline', () => {
    expect(PIN_SHAPES.alpr.shape).toBe('roundedSquare');
    expect(PIN_SHAPES.speed.shape).toBe('circle');
    expect(PIN_SHAPES.red_light.shape).toBe('diamond');
    expect(new Set(TYPES.map((t) => PIN_SHAPES[t].shape)).size).toBe(3);
  });

  it('matches the geometry the pin images were generated from', () => {
    const json = JSON.parse(readFileSync(join(ROOT, 'brand', 'pins', 'shapes.json'), 'utf8')) as {
      box: number;
      ring: number;
      shapes: unknown;
    };
    expect({ box: PIN_BOX, ring: PIN_RING, shapes: PIN_SHAPES }).toEqual(json);
  });

  it('keeps the speed pin the size of the round pin, and every shape inside the box', () => {
    // The round pin at its largest: radius 14 with a 2.5 ring.
    expect(pinReach(PIN_SHAPES.speed.outer)).toBe(16.5);
    for (const type of TYPES) {
      expect(pinReach(PIN_SHAPES[type].outer)).toBeLessThan(PIN_BOX / 2);
      expect(pinReach(PIN_SHAPES[type].outer)).toBeGreaterThan(pinReach(PIN_SHAPES[type].inner));
    }
  });

  it.each(TYPES.flatMap((type) => SCHEMES.map((scheme) => [type, scheme] as const)))(
    '%s %s: the image is the type color inside its ring, at @1x, @2x and @3x',
    (type, scheme) => {
      for (const scale of [1, 2, 3]) {
        const file = join(PINS, `${type}-${scheme}${scale === 1 ? '' : `@${scale}x`}.png`);
        const img = decodePng(file);
        expect([img.width, img.height]).toEqual([PIN_BOX * scale, PIN_BOX * scale]);
        if (scale !== 3) continue;
        const c = Math.floor(img.width / 2);
        const centre = (c * img.width + c) * 4;
        expect(hex(img.px, centre)).toBe(colors[scheme].camera[type]);
        // Halfway through the ring, straight out from the middle of a side.
        const outline = PIN_SHAPES[type].inner;
        const toward = outline.kind === 'rect' ? (outline.rotate * Math.PI) / 180 : 0;
        const out = pinReach(outline, outline.kind === 'rect' ? outline.rotate : 0) + PIN_RING / 2;
        const rx = Math.floor((PIN_BOX / 2 + out * Math.cos(toward)) * scale);
        const ry = Math.floor((PIN_BOX / 2 + out * Math.sin(toward)) * scale);
        const ring = (ry * img.width + rx) * 4;
        expect(hex(img.px, ring)).toBe(pinRingColor(colors[scheme], type));
        expect(img.px[ring + 3]).toBe(255);
        // Clear outside the ring.
        const outside = (c * img.width + img.width - 1) * 4;
        expect(img.px[outside + 3]).toBe(0);
      }
    },
  );
});

describe('shape-coded pin styles', () => {
  it.each(SCHEMES)('%s: off, the round pins show and the shaped ones are hidden', (scheme) => {
    const styles = cameraLayerStyles(colors[scheme], scheme);
    expect(styles.cameraCircleLayout).toEqual({ visibility: 'visible' });
    expect(styles.cameraShape).toMatchObject({ visibility: 'none' });
  });

  it.each(SCHEMES)('%s: on, each type draws its own shape image in this look', (scheme) => {
    const styles = cameraLayerStyles(colors[scheme], scheme, { shapedPins: true });
    expect(styles.cameraCircleLayout).toEqual({ visibility: 'none' });
    expect(styles.cameraShape).toMatchObject({
      visibility: 'visible',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    });
    for (const type of TYPES) {
      const name = evaluate(styles.cameraShape?.['icon-image'], { type }) as string;
      expect(CAMERA_PIN_IMAGES[name]).toMatchObject({ type, scheme });
    }
  });

  it('fades shaped pins in with the heat map, like the round pins', () => {
    const styles = cameraLayerStyles(colors.light, 'light', {
      shapedPins: true,
      fadeIn: { start: 9, end: 11 },
    });
    expect(styles.cameraShape).toMatchObject({ visibility: 'visible' });
    expect(styles.cameraGlyphPaint?.['icon-opacity']).toEqual([
      'interpolate',
      ['linear'],
      ['zoom'],
      9,
      0,
      11,
      1,
    ]);
    expect(styles.cameraCircle?.['circle-opacity']).toBeDefined();
  });

  it('shows shaped pins fully once the heat map is turned off', () => {
    // The shape layer shares the glyphs' paint: without the fade it must say 1, not nothing.
    const styles = cameraLayerStyles(colors.light, 'light', { shapedPins: true });
    expect(styles.cameraGlyphPaint).toEqual({ 'icon-opacity': 1 });
  });

  it('sizes the shapes so the speed pin matches the round pin at every zoom', () => {
    const styles = cameraLayerStyles(colors.light, 'light', { shapedPins: true });
    const size = styles.cameraShape?.['icon-size'] as unknown[];
    const radius = styles.cameraCircle?.['circle-radius'] as unknown[];
    const stroke = styles.cameraCircle?.['circle-stroke-width'] as number;
    expect(size.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']]);
    for (let i = 3; i < size.length; i += 2) {
      expect(size[i]).toBe(radius[i]);
      expect((size[i + 1] as number) * pinReach(PIN_SHAPES.speed.outer)).toBeCloseTo(
        (radius[i + 1] as number) + stroke,
        5,
      );
    }
  });
});

describe('CameraLayer with shape-coded pins', () => {
  const CAMERAS: Camera[] = [{ id: 'osm-n1', lat: 0, lon: 0, type: 'speed' }];

  it('registers the pin images and follows the setting', async () => {
    useSettings.setState({ theme: 'light', shapedCameraPins: false });
    await render(<CameraLayer cameras={CAMERAS} visibleTypes={TYPES} />);
    const images = screen.getByTestId('images').props.images as Record<string, number>;
    for (const name of Object.keys(CAMERA_PIN_IMAGES)) expect(images[name]).toBeDefined();
    expect(screen.getByTestId('layer-cameras-camera').props.layout).toEqual({
      visibility: 'visible',
    });
    expect(screen.getByTestId('layer-cameras-camera-shape').props.layout).toMatchObject({
      visibility: 'none',
    });

    await act(async () => useSettings.setState({ shapedCameraPins: true }));
    expect(screen.getByTestId('layer-cameras-camera').props.layout).toEqual({ visibility: 'none' });
    expect(screen.getByTestId('layer-cameras-camera-shape').props.layout).toMatchObject({
      visibility: 'visible',
    });
  });

  it('draws the shapes between the round pins and the glyphs', async () => {
    useSettings.setState({ shapedCameraPins: true });
    await render(<CameraLayer cameras={CAMERAS} visibleTypes={TYPES} />);
    const ids: string[] = [];
    const walk = (node: ReturnType<typeof screen.toJSON>) => {
      if (!node) return;
      if (Array.isArray(node)) return node.forEach(walk);
      const id = node.props.testID as string | undefined;
      if (id?.startsWith('layer-')) ids.push(id);
      node.children?.forEach((c) => typeof c !== 'string' && walk(c));
    };
    walk(screen.toJSON());
    const at = (id: string) => ids.indexOf(id);
    expect(at('layer-cameras-camera-shape')).toBe(at('layer-cameras-camera') + 1);
    expect(at('layer-cameras-camera-glyph')).toBe(at('layer-cameras-camera-shape') + 1);
  });
});
