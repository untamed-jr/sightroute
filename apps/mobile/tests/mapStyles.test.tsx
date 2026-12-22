import { describe, expect, it, jest } from '@jest/globals';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { Camera } from '@sightroute/core';
import { act, render, screen } from '@testing-library/react-native';

import { MAP_STYLES } from '../src/map/styles';
import { NavMap } from '../src/nav/NavMap';
import { useSettings } from '../src/state/settings';
import type { ColorScheme } from '../src/theme/tokens';
import { eastRoute } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

type MockProps = { children?: import('react').ReactNode; id?: string; [key: string]: unknown };

// MapLibre is native-only: the map, sources and layers become views that keep their props.
jest.mock('@maplibre/maplibre-react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const keep =
    (kind: string) =>
    ({ children, ref: _ref, ...props }: MockProps) =>
      React.createElement(
        View,
        { ...props, testID: (props.testID as string | undefined) ?? `${kind}-${props.id}` },
        children,
      );
  return {
    Map: keep('map'),
    Camera: () => null,
    GeoJSONSource: keep('source'),
    Layer: keep('layer'),
    Images: () => null,
  };
});

const SCHEMES: ColorScheme[] = ['light', 'dark'];
const OPENFREEMAP = 'https://tiles.openfreemap.org/';

function layer(scheme: ColorScheme, id: string) {
  const found = MAP_STYLES[scheme].layers.find((l) => l.id === id);
  if (!found) throw new Error(`no layer ${id} in ${scheme}`);
  return found as { type: string; paint?: Record<string, unknown> };
}

describe('MAP_STYLES', () => {
  it.each(SCHEMES)('%s validates against the MapLibre style spec', (scheme) => {
    expect(validateStyleMin(MAP_STYLES[scheme])).toEqual([]);
  });

  it.each(SCHEMES)('%s only talks to OpenFreeMap', (scheme) => {
    const style = MAP_STYLES[scheme];
    const urls: string[] = [];
    for (const source of Object.values(style.sources)) {
      if ('url' in source && source.url) urls.push(source.url);
      if ('tiles' in source && source.tiles) urls.push(...source.tiles);
    }
    if (style.glyphs) urls.push(style.glyphs);
    if (typeof style.sprite === 'string') urls.push(style.sprite);
    else if (style.sprite) urls.push(...style.sprite.map((s) => s.url));
    expect(urls.length).toBeGreaterThan(2);
    for (const url of urls) expect(url.startsWith(OPENFREEMAP)).toBe(true);
  });

  it.each(SCHEMES)('%s has 3D buildings', (scheme) => {
    expect(layer(scheme, 'building-3d').type).toBe('fill-extrusion');
  });

  it.each(SCHEMES)('%s draws no POI layers (the app draws its own pins)', (scheme) => {
    expect(MAP_STYLES[scheme].layers.filter((l) => l.id.startsWith('poi_'))).toEqual([]);
  });

  it('uses the Daylight and Night drive land and water colors', () => {
    expect(layer('light', 'background').paint?.['background-color']).toBe('#F5F3EF');
    expect(layer('dark', 'background').paint?.['background-color']).toBe('#0E1520');
    expect(layer('light', 'water').paint?.['fill-color']).toBe('#A8D4F2');
    expect(layer('dark', 'water').paint?.['fill-color']).toBe('#0A2236');
  });
});

describe('switching light and dark on an open map', () => {
  const CAMERA: Camera = { id: 'osm-n1', lat: 0, lon: 0.005, type: 'alpr', directions: [] };

  function navMap(scheme: ColorScheme) {
    return (
      <NavMap
        scheme={scheme}
        route={eastRoute()}
        cameras={[CAMERA]}
        following={false}
        onUserPan={() => undefined}
      />
    );
  }

  function expectTripLayers() {
    expect(screen.getByTestId('layer-trip-line-far-casing')).toBeOnTheScreen();
    expect(screen.getByTestId('layer-trip-line-near-line')).toBeOnTheScreen();
    expect(screen.getByTestId('layer-trip-cameras-camera')).toBeOnTheScreen();
    expect(screen.getByTestId('layer-trip-cameras-camera-glyph')).toBeOnTheScreen();
  }

  /** Layer test ids in drawing order (first is drawn lowest). */
  function layerOrder(): string[] {
    const ids: string[] = [];
    const walk = (node: ReturnType<typeof screen.toJSON>) => {
      if (!node) return;
      if (Array.isArray(node)) return node.forEach(walk);
      const id = node.props.testID as string | undefined;
      if (id?.startsWith('layer-')) ids.push(id);
      node.children?.forEach((c) => typeof c !== 'string' && walk(c));
    };
    walk(screen.toJSON());
    return ids;
  }

  function expectGlow(visibility: 'visible' | 'none') {
    const order = layerOrder();
    // Directly under the pins, whichever look is showing.
    expect(order.indexOf('layer-trip-cameras-camera-glow')).toBe(
      order.indexOf('layer-trip-cameras-camera') - 1,
    );
    expect(screen.getByTestId('layer-trip-cameras-camera-glow').props.layout).toEqual({
      visibility,
    });
  }

  it('swaps the whole map style and keeps the route and camera layers', async () => {
    useSettings.setState({ theme: 'light' });
    const view = await render(navMap('light'));
    expect(screen.getByTestId('nav-map').props.mapStyle).toBe(MAP_STYLES.light);
    expectTripLayers();
    expectGlow('none');

    await act(async () => useSettings.setState({ theme: 'dark' }));
    await view.rerender(navMap('dark'));
    expect(screen.getByTestId('nav-map').props.mapStyle).toBe(MAP_STYLES.dark);
    expectTripLayers();
    expectGlow('visible');
  });
});
