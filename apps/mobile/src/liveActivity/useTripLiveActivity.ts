import type { Units } from '@sightroute/core';
import { useEffect, useState } from 'react';

import { LiveActivityModule } from '../../modules/live-activity';
import type { ActiveAlert } from '../alerts/useCameraAlerts';
import type { NavSnapshot } from '../nav/navigationSession';
import { useSettings } from '../state/settings';
import { liveActivityStateFor } from './content';
import { createLiveActivitySession } from './session';

/**
 * Shows the trip on the Lock Screen and in the Dynamic Island for as long as the component is
 * mounted: starts the Live Activity with the trip, keeps it current, and ends it on arrival,
 * when the trip ends, or when the driver turns the setting off. Does nothing on Android or in a
 * build without the widget extension.
 */
export function useTripLiveActivity(
  nav: NavSnapshot,
  alert: ActiveAlert | null,
  units: Units,
): void {
  const enabled = useSettings((s) => s.liveActivity);
  const [session] = useState(() => createLiveActivitySession(LiveActivityModule));

  useEffect(() => {
    if (nav.status === 'ended' || nav.status === 'error') {
      session.finish();
      return;
    }
    const state = liveActivityStateFor(nav, alert, units, Date.now());
    if (nav.status === 'arrived') session.finish(enabled ? state : undefined);
    else session.sync(state, enabled);
  }, [session, nav, alert, units, enabled]);

  // The trip's screen is gone: so is the activity (unless it is showing the arrival).
  useEffect(() => () => session.finish(), [session]);
}
