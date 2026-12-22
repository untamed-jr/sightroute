import { describe, expect, it, jest } from '@jest/globals';
import type { LatLng } from '@sightroute/core';
import { render, screen } from '@testing-library/react-native';
import type { FeatureCollection, Point } from 'geojson';

import { StopsLayer } from '../src/map/StopsLayer';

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
      React.createElement(View, { ...props, testID: `${kind}-${props.id}` }, children);
  return { GeoJSONSource: keep('source'), Layer: keep('layer') };
});

const STOPS: LatLng[] = [
  { lat: 37.8, lon: -122.27 },
  { lat: 37.81, lon: -122.26 },
];

describe('StopsLayer', () => {
  it('draws each stop with its number, in trip order', async () => {
    await render(<StopsLayer id="trip-stops" stops={STOPS} />);
    const data = screen.getByTestId('source-trip-stops').props.data as FeatureCollection<
      Point,
      { label: string }
    >;
    expect(data.features.map((f) => [f.geometry.coordinates, f.properties.label])).toEqual([
      [[-122.27, 37.8], '1'],
      [[-122.26, 37.81], '2'],
    ]);
    expect(screen.getByTestId('layer-trip-stops-circle')).toBeTruthy();
    expect(screen.getByTestId('layer-trip-stops-label').props.layout).toMatchObject({
      'text-field': ['get', 'label'],
    });
  });

  it('numbers from `firstNumber`, so stops already reached keep their place', async () => {
    await render(<StopsLayer id="s" stops={STOPS.slice(1)} firstNumber={2} />);
    const data = screen.getByTestId('source-s').props.data as FeatureCollection<
      Point,
      { label: string }
    >;
    expect(data.features.map((f) => f.properties.label)).toEqual(['2']);
  });

  it('draws nothing without stops, but keeps its place among the layers', async () => {
    await render(<StopsLayer id="none" stops={[]} />);
    const data = screen.getByTestId('source-none').props.data as FeatureCollection;
    expect(data.features).toEqual([]);
  });
});
