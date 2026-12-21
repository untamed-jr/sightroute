import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { SheetHeader } from '../src/components/SheetHeader';
import { mapStrings } from '../src/i18n/map';
import { CameraDetail } from '../src/map/CameraDetailSheet';
import { LayersPanel } from '../src/map/LayersSheet';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@gorhom/bottom-sheet', () => ({
  __esModule: true,
  ...jest.requireActual<object>('@gorhom/bottom-sheet/mock'),
}));

/** The testIDs of a header row's children, left to right. */
function order(testID: string): Array<string | undefined> {
  const row = screen.getByTestId(testID);
  expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: 'row' });
  return screen
    .getByTestId(testID)
    .children.map((child) =>
      typeof child === 'string' ? undefined : (child.props.testID as string | undefined),
    );
}

describe('sheet header', () => {
  it('puts the close button first, on the left, clear of the top-right corner', async () => {
    const onClose = jest.fn();
    await render(<SheetHeader title="Title" onClose={onClose} closeLabel="Close" testID="h" />);
    expect(order('h')[0]).toBe('h-close');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('header', { name: 'Title' })).toBeOnTheScreen();
  });

  it('has no close button without onClose', async () => {
    await render(<SheetHeader title="Title" closeLabel="Close" testID="h" />);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Map layers: close on the left of the title', async () => {
    const onClose = jest.fn();
    await render(<LayersPanel onClose={onClose} />);
    expect(order('layers-header')[0]).toBe('layers-header-close');
    await fireEvent.press(screen.getByRole('button', { name: mapStrings.layersSheet.done }));
    expect(onClose).toHaveBeenCalled();
  });

  it('camera details: the same placement', async () => {
    const onClose = jest.fn();
    await render(
      <CameraDetail
        camera={{ id: 'osm-n1', lat: 0, lon: 0, type: 'alpr', directions: [] }}
        onClose={onClose}
      />,
    );
    expect(order('camera-detail-header')[0]).toBe('camera-detail-header-close');
    await fireEvent.press(screen.getByRole('button', { name: mapStrings.detail.close }));
    expect(onClose).toHaveBeenCalled();
  });
});
