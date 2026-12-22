import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { Attribution, SearchCredits } from '../src/map/overlays';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const labels = () =>
  screen.getAllByRole('link').map((link) => link.props.accessibilityLabel as string);

const MAP = '© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap';
const GEOAPIFY = 'Powered by Geoapify';
const ORS = '© openrouteservice by HeiGIT | Data from OpenStreetMap';

describe('map credits', () => {
  it('credits the map alone, then who plans routes', async () => {
    const view = await render(<Attribution />);
    expect(labels()).toEqual([MAP]);
    await view.rerender(<Attribution routing />);
    expect(labels()).toEqual([MAP, GEOAPIFY]);
    await view.rerender(<Attribution routing backupRouting />);
    expect(labels()).toEqual([MAP, GEOAPIFY, ORS]);
  });

  it('links openrouteservice’s credit to its website', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<Attribution routing backupRouting />);
    await fireEvent.press(screen.getByRole('link', { name: ORS }));
    expect(openURL).toHaveBeenLastCalledWith('https://openrouteservice.org');
  });

  it('credits LocationIQ and Overture under a list only when they may have answered', async () => {
    const view = await render(<SearchCredits />);
    expect(labels()).toEqual([GEOAPIFY, '© OpenStreetMap contributors']);
    await view.rerender(<SearchCredits locationiq overture />);
    expect(labels()).toEqual([
      GEOAPIFY,
      'Search by LocationIQ.com',
      '© OpenStreetMap contributors',
      'Places: Overture Maps',
    ]);
  });
});
