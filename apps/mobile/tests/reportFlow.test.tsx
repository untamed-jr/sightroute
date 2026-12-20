import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { reportStrings } from '../src/i18n/report';
import { ReportFlow } from '../src/map/ReportFlow';
import { ParkingOffer } from '../src/nav/ParkingOffer';
import { OsmNoteError, type NoteReport } from '../src/report/osmNote';
import { useParking } from '../src/state/parking';
import { useReports } from '../src/state/reports';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@gorhom/bottom-sheet', () => ({
  __esModule: true,
  ...jest.requireActual<object>('@gorhom/bottom-sheet/mock'),
}));

const seed = { kind: 'missing' as const, lat: 40, lon: -105 };

describe('ReportFlow', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useReports.getState().clearAll();
    useParking.getState().clear();
  });

  it('shows the explainer once, then sends and links the note', async () => {
    const send = jest.fn(async (_r: NoteReport) => ({
      id: 77,
      url: 'https://www.openstreetmap.org/note/77',
    }));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    const onClose = jest.fn();
    await render(<ReportFlow seed={seed} onClose={onClose} send={send} />);

    expect(screen.getByText(reportStrings.explainer.body)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('report-explainer-continue'));
    expect(useReports.getState().explainerSeen).toBe(true);

    await fireEvent.press(screen.getByTestId('report-type-speed'));
    await fireEvent.press(screen.getByTestId('report-facing-east'));
    await fireEvent.changeText(screen.getByTestId('report-comment'), 'by the school');
    await fireEvent.press(screen.getByTestId('report-send'));

    await waitFor(() => expect(screen.getByTestId('report-done')).toBeOnTheScreen());
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'missing',
        type: 'speed',
        facing: 'east',
        comment: 'by the school',
      }),
    );
    expect(useReports.getState().sentAt).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('report-note-link'));
    expect(open).toHaveBeenCalledWith('https://www.openstreetmap.org/note/77');
  });

  it('skips the explainer once seen and shows an error that can be retried', async () => {
    useReports.getState().markExplainerSeen();
    const send = jest
      .fn<(r: NoteReport) => Promise<{ id: number; url: string }>>()
      .mockRejectedValueOnce(new OsmNoteError('network', 'x'))
      .mockResolvedValueOnce({ id: 5, url: 'u' });
    await render(<ReportFlow seed={seed} onClose={jest.fn()} send={send} />);
    await fireEvent.press(screen.getByTestId('report-send'));
    await waitFor(() => expect(screen.getByTestId('report-error')).toBeOnTheScreen());
    expect(screen.getByText(reportStrings.errors.network)).toBeOnTheScreen();
    expect(useReports.getState().sentAt).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('report-send'));
    await waitFor(() => expect(screen.getByTestId('report-done')).toBeOnTheScreen());
  });

  it('refuses a sixth report within the hour without calling the network', async () => {
    useReports.getState().markExplainerSeen();
    const now = 5_000_000_000;
    for (let i = 5; i >= 1; i--) useReports.getState().recordSend(now - i * 60_000);
    const send = jest.fn(async (_r: NoteReport) => ({ id: 1, url: 'u' }));
    await render(<ReportFlow seed={seed} onClose={jest.fn()} send={send} now={() => now} />);
    await fireEvent.press(screen.getByTestId('report-send'));
    await waitFor(() => expect(screen.getByTestId('report-error')).toBeOnTheScreen());
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText(/5 reports in the last hour/)).toBeOnTheScreen();
  });

  it('reports a gone camera', async () => {
    useReports.getState().markExplainerSeen();
    const send = jest.fn(async (_r: NoteReport) => ({ id: 9, url: 'u' }));
    const camera = { id: 'osm-n1', lat: 1, lon: 2, type: 'alpr' as const };
    await render(<ReportFlow seed={{ kind: 'gone', camera }} onClose={jest.fn()} send={send} />);
    expect(screen.queryByTestId('report-type')).toBeNull();
    await fireEvent.press(screen.getByTestId('report-send'));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'gone', camera })),
    );
  });
});

describe('ParkingOffer', () => {
  it('saves the destination on the device when accepted', async () => {
    useParking.getState().clear();
    await render(
      <ParkingOffer destination={{ id: 'd', name: 'Mall', label: 'Mall', lat: 12, lon: 34 }} />,
    );
    await fireEvent.press(screen.getByTestId('parking-offer-save'));
    expect(useParking.getState().spot).toMatchObject({ lat: 12, lon: 34 });
    expect(screen.getByTestId('parking-offer-saved')).toBeOnTheScreen();
  });
});
