import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { PuckLayer } from '../src/map/PuckLayer';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@maplibre/maplibre-react-native', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const withId = (props: { id?: string; children?: React.ReactNode; layout?: unknown }) => (
    <View testID={props.id} accessibilityHint={JSON.stringify(props.layout ?? null)}>
      {props.children}
    </View>
  );
  return {
    GeoJSONSource: withId,
    Layer: withId,
    Images: () => <View testID="puck-images" />,
  };
});

const here = { lat: 37.78, lon: -122.4 };

describe('PuckLayer', () => {
  it('draws the original dot by default', async () => {
    await render(<PuckLayer id="p" position={here} heading={90} puckStyle="dot" />);
    expect(screen.getByTestId('p-dot')).toBeOnTheScreen();
    expect(screen.queryByTestId('p-vehicle')).toBeNull();
  });

  it('draws the chosen vehicle, turned to the course and flat on the map', async () => {
    await render(<PuckLayer id="p" position={here} heading={90} puckStyle="pickup" />);
    const layout = JSON.parse(String(screen.getByTestId('p-vehicle').props.accessibilityHint));
    expect(layout).toMatchObject({
      'icon-image': 'puck-pickup',
      'icon-rotate': ['get', 'heading'],
      'icon-rotation-alignment': 'map',
      'icon-pitch-alignment': 'map',
    });
    expect(screen.getByTestId('puck-images')).toBeOnTheScreen();
  });

  it('falls back to the dot while the heading is unknown', async () => {
    await render(<PuckLayer id="p" position={here} puckStyle="car" />);
    expect(screen.getByTestId('p-dot')).toBeOnTheScreen();
    expect(screen.queryByTestId('p-vehicle')).toBeNull();
  });
});
