import { describe, expect, it, jest } from '@jest/globals';
import type { Camera, Maneuver } from '@sightroute/core';
import { render, screen } from '@testing-library/react-native';

import { AlertCard } from '../src/alerts/AlertCard';
import { guidanceSizes } from '../src/nav/guidanceSizes';
import { ManeuverBanner } from '../src/nav/ManeuverBanner';
import { SpeedLimitSign } from '../src/nav/SpeedLimitSign';
import { useSettings } from '../src/state/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const SMALL = { mapWidth: 375, mapHeight: 667, barWidth: 375, fontScale: 1 };
const BIG = { mapWidth: 430, mapHeight: 932, barWidth: 430, fontScale: 1 };

const turn = (street: string): Maneuver => ({
  type: 'right',
  instruction: `Turn right onto ${street}.`,
  streetNames: [street],
  lengthMeters: 100,
  timeSeconds: 10,
  beginShapeIndex: 0,
  endShapeIndex: 1,
});

describe('extra-large guidance components', () => {
  it('the camera alert banner grows, text and icon', async () => {
    const camera: Camera = { id: 'osm-n1', lat: 0, lon: 0, type: 'speed' };
    const sizes = guidanceSizes(true, SMALL).alert;
    await render(
      <AlertCard
        alert={{ camera, distanceMeters: 150 }}
        units="imperial"
        onDismiss={() => undefined}
        sizes={sizes}
      />,
    );
    expect(screen.getByTestId('alert-distance')).toHaveStyle({ fontSize: 52, lineHeight: 58 });
    expect(screen.getByTestId('alert-name')).toHaveStyle({ fontSize: 28 });
    expect(screen.getByTestId('alert-distance').props.maxFontSizeMultiplier).toBeCloseTo(60 / 52);
  });

  it('the shaped alert icon grows too', async () => {
    useSettings.setState({ shapedCameraPins: true });
    const camera: Camera = { id: 'osm-n1', lat: 0, lon: 0, type: 'red_light' };
    await render(
      <AlertCard
        alert={{ camera, distanceMeters: 150 }}
        units="imperial"
        onDismiss={() => undefined}
        sizes={guidanceSizes(true, SMALL).alert}
      />,
    );
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId('camera-shape-diamond', hidden)).toBeOnTheScreen();
    expect(screen.getByTestId('camera-badge-red_light', hidden)).toHaveStyle({
      width: 64,
      height: 64,
    });
    useSettings.setState({ shapedCameraPins: false });
  });

  it('the speed limit sign and speed grow, with the sign widening to fit', async () => {
    const sizes = guidanceSizes(true, SMALL).speed;
    await render(
      <SpeedLimitSign
        readout={{ limit: 35, speed: 41, over: true }}
        units="imperial"
        sizes={sizes}
      />,
    );
    expect(screen.getByTestId('speed-limit-number')).toHaveStyle({ fontSize: 42 });
    expect(screen.getByTestId('current-speed-number')).toHaveStyle({ fontSize: 38 });
    expect(screen.getByTestId('speed-limit-sign')).toHaveStyle({ minWidth: 76 });
    expect(screen.getByTestId('current-speed-over')).toHaveStyle({ minWidth: 76, minHeight: 76 });
  });

  it('keeps the "Then" row on a tall phone and drops it on a short one', async () => {
    const view = await render(
      <ManeuverBanner
        maneuver={turn('Oak Street')}
        next={turn('Elm Street')}
        distanceMeters={300}
        units="imperial"
        sizes={guidanceSizes(true, BIG).banner}
      />,
    );
    expect(screen.getByTestId('maneuver-then')).toHaveStyle({ fontSize: 21 });
    await view.rerender(
      <ManeuverBanner
        maneuver={turn('Oak Street')}
        next={turn('Elm Street')}
        distanceMeters={300}
        units="imperial"
        sizes={guidanceSizes(true, SMALL).banner}
      />,
    );
    expect(screen.queryByTestId('maneuver-then')).toBeNull();
    expect(screen.getByTestId('maneuver-title')).toHaveTextContent('Oak Street');
  });
});
