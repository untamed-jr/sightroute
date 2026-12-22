import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import AboutScreen from '../src/app/about';
import { strings } from '../src/i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
}));

const a = strings.about;

describe('about screen', () => {
  it('shows the promise, licence and OpenStreetMap attribution', async () => {
    await render(<AboutScreen />);
    expect(screen.getByText('Free forever. No ads, no tracking, no accounts.')).toBeTruthy();
    expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
    expect(screen.getByText(a.license)).toBeTruthy();
    expect(screen.getByText(/Apache License 2.0/)).toBeTruthy();
    expect(screen.queryByText(/sightroute/)).toBeNull();
  });

  it('opens the privacy policy and source code', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AboutScreen />);
    await fireEvent.press(screen.getByRole('link', { name: a.privacyPolicy }));
    await fireEvent.press(screen.getByRole('link', { name: a.sourceCode }));
    expect(openURL.mock.calls.map((c) => c[0])).toEqual([
      'https://untamed-jr.github.io/sightroute/privacy.html',
      'https://github.com/untamed-jr/sightroute',
    ]);
  });

  it('credits Geoapify for routes and search, linking to its website', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AboutScreen />);
    expect(screen.getByText(a.routing)).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: a.geoapify }));
    expect(openURL).toHaveBeenLastCalledWith('https://www.geoapify.com/');
  });

  it('credits the backups used when Geoapify is busy, with the link-back LocationIQ asks for', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AboutScreen />);
    expect(screen.getByText(a.backups)).toBeTruthy();
    // LocationIQ's free plan asks for this exact wording, linked to its site.
    expect(a.locationiq).toBe('Search by LocationIQ.com');
    await fireEvent.press(screen.getByRole('link', { name: a.locationiq }));
    expect(openURL).toHaveBeenLastCalledWith('https://locationiq.com');
    // openrouteservice's terms ask for this exact wording, linked to its site.
    expect(a.openrouteservice).toBe('© openrouteservice by HeiGIT | Data from OpenStreetMap');
    await fireEvent.press(screen.getByRole('link', { name: a.openrouteservice }));
    expect(openURL).toHaveBeenLastCalledWith('https://openrouteservice.org');
  });

  it('credits Overture Maps for business search, and OpenStreetMap for the data', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AboutScreen />);
    expect(screen.getByText(a.businesses)).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: a.overture }));
    expect(openURL).toHaveBeenLastCalledWith('https://overturemaps.org/');
    await fireEvent.press(screen.getByRole('link', { name: a.osmCopyright }));
    expect(openURL).toHaveBeenLastCalledWith('https://www.openstreetmap.org/copyright');
  });
});
