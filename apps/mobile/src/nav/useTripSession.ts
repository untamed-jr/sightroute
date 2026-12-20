import { createSpeedingWatcher, speedingThresholdIn, type Fix } from '@sightroute/core';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { createRouteAlertFilter } from '../alerts/nearest';
import { playAlertSound, prepareAlertAudio, releaseAlertAudio } from '../alerts/sounds';
import { useCameraAlerts, type CameraAlerts } from '../alerts/useCameraAlerts';
import { useCameraIndex } from '../data/useCameraIndex';
import { useSettings } from '../state/settings';
import type { FixContext } from './navigationSession';
import { speedReadout, type SpeedReadout } from './speedReadout';
import { useTripHub, type TripHost } from './tripHub';
import { useNavigation, type Navigation } from './useNavigation';

export interface TripSession {
  nav: Navigation;
  alerts: CameraAlerts;
  muted: boolean;
  setMuted(muted: boolean): void;
  /** The speed limit sign's numbers for the latest fix. */
  speed: SpeedReadout;
}

/**
 * Runs a trip for as long as the component is mounted: location, guidance, rerouting, camera
 * alerts and their sounds, and publishes it to the trip hub for the other display.
 *
 * Used by exactly one component at a time: the phone's trip screen, or the CarPlay map for a
 * trip started in the car.
 */
export function useTripSession(mode: 'route' | 'drive', host: TripHost): TripSession {
  const units = useSettings((s) => s.units);
  const alertTypes = useSettings((s) => s.alertTypes);
  const alertDistanceMeters = useSettings((s) => s.alertDistanceMeters);
  const alertSound = useSettings((s) => s.alertSound);
  const alertVoice = useSettings((s) => s.alertVoice);
  const alertHaptics = useSettings((s) => s.alertHaptics);
  const showSpeedLimit = useSettings((s) => s.showSpeedLimit);
  const speedingThreshold = useSettings((s) => s.speedingThreshold);
  const speedingChime = useSettings((s) => s.speedingChime);

  const { index } = useCameraIndex();
  const [muted, setMuted] = useState(false);

  const alertSettings = useMemo(
    () => ({ alertTypes, alertDistanceMeters, alertSound, alertVoice, alertHaptics, units }),
    [alertTypes, alertDistanceMeters, alertSound, alertVoice, alertHaptics, units],
  );
  const alerts = useCameraAlerts(index, alertSettings, { muted });
  // Route mode: only cameras on the route alert. Which cameras those are is decided inside the
  // fix callback, from the route and off-route state the session worked out for that same fix.
  // Keep it out of React state: state reaches the alerts a render late, and a fix or two then
  // run with the previous filter (none at all for the first fix of a trip).
  const [routeAlertFilter] = useState(createRouteAlertFilter);
  const handleAlertFix = alerts.handleFix;
  const onFix = useCallback(
    (fix: Fix, context: FixContext) => handleAlertFix(fix, routeAlertFilter(context, index)),
    [handleAlertFix, routeAlertFilter, index],
  );
  const nav = useNavigation({ mode, index, muted, onFix });

  // Audio session for the trip, released when it ends.
  useEffect(() => {
    void prepareAlertAudio();
    return releaseAlertAudio;
  }, []);

  // The speed limit sign, worked out here (the trip's host) so that the chime plays once however
  // many displays show the trip.
  const speedNumbers = speedReadout(nav, { units, showSpeedLimit, speedingThreshold });
  const { limit, speed: currentSpeed, over } = speedNumbers;
  const speed = useMemo(() => ({ limit, speed: currentSpeed, over }), [limit, currentSpeed, over]);
  const [speedingWatcher] = useState(createSpeedingWatcher);
  useEffect(() => {
    const wentOver = speedingWatcher.update(
      speed.speed ?? undefined,
      speed.limit ?? undefined,
      speedingThresholdIn(speedingThreshold, units),
    );
    if (wentOver && speedingChime && !muted) playAlertSound('soft');
  }, [speed, speedingWatcher, speedingThreshold, units, speedingChime, muted]);

  const { alert, dismiss } = alerts;
  useEffect(() => {
    useTripHub.getState().publish({
      host,
      mode,
      nav,
      alert,
      muted,
      setMuted,
      dismissAlert: dismiss,
      speed,
    });
  }, [host, mode, nav, alert, muted, dismiss, speed]);
  useEffect(() => () => useTripHub.getState().retract(host), [host]);

  return { nav, alerts, muted, setMuted, speed };
}
