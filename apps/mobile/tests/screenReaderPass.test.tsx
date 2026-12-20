import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { reportStrings as t } from '../src/i18n/report';
import { ParkingSheet, SpotSheet } from '../src/map/SpotSheets';
import { ReportFlow } from '../src/map/ReportFlow';
import { ParkingOffer } from '../src/nav/ParkingOffer';
import { SpeedLimitSign } from '../src/nav/SpeedLimitSign';
import { TripSummaryCard } from '../src/nav/TripSummaryCard';
import { tripSummaryText, type TripSummary } from '../src/nav/tripSummary';
import { OsmNoteError } from '../src/report/osmNote';
import { useParking } from '../src/state/parking';
import { useReports } from '../src/state/reports';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@gorhom/bottom-sheet', () => ({
  __esModule: true,
  ...jest.requireActual<object>('@gorhom/bottom-sheet/mock'),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);

const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

describe('screen reader pass on the 0.3.0 screens', () => {
  beforeEach(async () => {
    announce.mockClear();
    await AsyncStorage.clear();
    useReports.getState().clearAll();
    useReports.getState().markExplainerSeen();
    useParking.getState().clear();
  });

  describe('report flow', () => {
    const seed = { kind: 'missing' as const, lat: 40, lon: -105 };

    it('names its choice groups', async () => {
      await render(<ReportFlow seed={seed} onClose={() => undefined} />);
      // A group stays non-accessible so VoiceOver reaches each radio; it carries the name.
      for (const [id, name] of [
        ['report-type', t.form.type],
        ['report-facing', t.form.facing],
      ] as const) {
        expect(screen.getByTestId(id).props).toMatchObject({
          accessibilityRole: 'radiogroup',
          accessibilityLabel: name,
        });
      }
      expect(screen.getByRole('radio', { name: 'Speed camera', checked: false })).toBeTruthy();
    });

    it('announces a failed send, read as one alert', async () => {
      const send = jest.fn(async () => {
        throw new OsmNoteError('network', 'offline');
      });
      await render(<ReportFlow seed={seed} onClose={() => undefined} send={send} />);
      await fireEvent.press(screen.getByTestId('report-send'));
      await waitFor(() => expect(screen.getByTestId('report-error')).toBeOnTheScreen());
      const error = screen.getByTestId('report-error');
      expect(error.props.accessible).toBe(true);
      expect(error.props.accessibilityLabel).toBe(`${t.errors.title}. ${t.errors.network}`);
      expect(announce).toHaveBeenCalledWith(`${t.errors.title}. ${t.errors.network}`);
    });

    it('announces a sent report', async () => {
      const send = jest.fn(async () => ({ id: 1, url: 'https://www.openstreetmap.org/note/1' }));
      await render(<ReportFlow seed={seed} onClose={() => undefined} send={send} />);
      await fireEvent.press(screen.getByTestId('report-send'));
      await waitFor(() => expect(screen.getByTestId('report-done')).toBeOnTheScreen());
      expect(announce).toHaveBeenCalledWith(`${t.done.title}. ${t.done.body}`);
    });
  });

  describe('spot pin sheet', () => {
    it('announces a saved parking spot as the sheet closes', async () => {
      const onClose = jest.fn();
      const point = { lat: 1, lon: 2 };
      await render(<SpotSheet report={point} park={point} onClose={onClose} />);
      await fireEvent.press(screen.getByTestId('spot-parked'));
      const save = screen.getByRole('button', { name: t.parking.save });
      expect(save.props.accessibilityHint).toBe(t.parking.saveHint);
      await fireEvent.press(save);
      expect(useParking.getState().spot).toMatchObject(point);
      expect(announce).toHaveBeenCalledWith(t.parking.saved);
      expect(onClose).toHaveBeenCalled();
    });

    it('the parked car sheet can be closed without clearing the spot', async () => {
      useParking.getState().save({ lat: 1, lon: 2 });
      const spot = useParking.getState().spot!;
      const onClose = jest.fn();
      await render(
        <ParkingSheet spot={spot} now={spot.savedAt} onRoute={() => undefined} onClose={onClose} />,
      );
      await fireEvent.press(screen.getByRole('button', { name: t.parking.close }));
      expect(onClose).toHaveBeenCalled();
      expect(useParking.getState().spot).toBeDefined();
    });
  });

  it('the parking offer announces the saved spot (iOS has no live regions)', async () => {
    await render(<ParkingOffer at={{ lat: 1, lon: 2 }} />);
    await fireEvent.press(screen.getByRole('button', { name: t.parking.offerYes }));
    expect(screen.getByTestId('parking-offer-saved')).toBeOnTheScreen();
    expect(announce).toHaveBeenCalledWith(t.parking.offerSaved);
  });

  it('the trip summary is announced when it appears', async () => {
    const summary: TripSummary = {
      outcome: 'arrived',
      mode: 'route',
      destinationName: 'Library',
      durationSeconds: 600,
      distanceMeters: 5000,
      passed: { alpr: 0, speed: 1, red_light: 0 },
    };
    await render(<TripSummaryCard summary={summary} units="imperial" onDone={() => undefined} />);
    const text = tripSummaryText(summary, 'imperial');
    expect(announce).toHaveBeenCalledTimes(1);
    const spoken = announce.mock.calls[0]![0];
    expect(spoken).toContain(text.title);
    expect(spoken).toContain(text.stats);
    expect(screen.getByRole('header', { name: text.title })).toBeOnTheScreen();
  });

  it('the speed limit sign is one text element with a summary', async () => {
    await render(
      <SpeedLimitSign readout={{ limit: 35, speed: 41, over: true }} units="imperial" />,
    );
    const sign = screen.getByTestId('speed-readout');
    expect(sign.props.accessible).toBe(true);
    expect(sign.props.accessibilityRole).toBe('text');
    expect(sign.props.accessibilityLabel).toBe(
      'Speed limit 35 mph. Your speed 41 mph, over the limit.',
    );
  });
});
