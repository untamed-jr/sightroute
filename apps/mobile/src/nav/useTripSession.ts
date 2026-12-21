import { createSpeedingWatcher, speedingThresholdIn, type Fix } from '@sightroute/core';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { createRouteAlertFilter } from '../alerts/nearest';
import { playAlertSound, prepareAlertAudio, releaseAlertAudio } from '../alerts/sounds';
import { useCameraAlerts, type CameraAlerts } from '../alerts/useCameraAlerts';
import { useCameraIndex } from '../data/useCameraIndex';
import { useTripLiveActivity } from '../liveActivity/useTripLiveActivity';
import { avoidTypesFor } from '../routing/cameraSummary';
import { useSpeedLimit, useSpeedLimitPackDownloads } from '../speedLimits/useSpeedLimit';
import { useSettings } from '../state/settings';
import { useTrip } from '../state/trip';
import type { FixContext } from './navigationSession';
import { liveSpeedLimitWanted, speedReadout, type SpeedReadout } from './speedReadout';
import { createTripTracker, type TripSummary } from './tripSummary';
import { useTripHub, type TripHost } from './tripHub';
import { useNavigation, type Navigation } from './useNavigation';

export interface TripSession {
  nav: Navigation;
  alerts: CameraAlerts;
  muted: boolean;
  setMuted(muted: boolean): void;
  /** The speed limit sign's numbers for the latest fix. */
  speed: SpeedReadout;
  /** Once the trip has ended or arrived: the summary card's numbers. Never stored. */
  summary: TripSummary | null;
}

/**
 * Runs a trip for as long as the component is mounted: location, guidance, rerouting, camera
 * alerts and their sounds, the Live Activity, and publishes it to the trip hub for the other
 * display.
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
  const alertNotifications = useSettings((s) => s.alertNotifications);
  const showSpeedLimit = useSettings((s) => s.showSpeedLimit);
  const speedingThreshold = useSettings((s) => s.speedingThreshold);
  const speedingChime = useSettings((s) => s.speedingChime);

  const { index } = useCameraIndex();
  const [muted, setMuted] = useState(false);

  const alertSettings = useMemo(
    () => ({
      alertTypes,
      alertDistanceMeters,
      alertSound,
      alertVoice,
      alertHaptics,
      alertNotifications,
      units,
    }),
    [
      alertTypes,
      alertDistanceMeters,
      alertSound,
      alertVoice,
      alertHaptics,
      alertNotifications,
      units,
    ],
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
  // What the trip was planned with, read before navigation starts (arrival clears the plan).
  const [tracker] = useState(() => {
    const trip = useTrip.getState();
    const planned = trip.planned;
    const privacy =
      mode === 'route' && trip.privacy && planned?.mode === 'privacy'
        ? {
            baselineCameraCount: planned.baselineCameraCount,
            avoidTypes: avoidTypesFor(useSettings.getState().avoidEnforcementCameras),
          }
        : undefined;
    return createTripTracker(
      { mode, destinationName: mode === 'route' ? trip.destination?.name : undefined, privacy },
      Date.now(),
    );
  });
  const nav = useNavigation({ mode, index, muted, onFix });
  // Counted as the trip goes; the same fix is only counted once, so this is safe to repeat.
  tracker.update(nav, index);
  const finished = nav.status === 'arrived' || nav.status === 'ended';
  const outcome = nav.status === 'arrived' ? 'arrived' : 'ended';
  // Made in the render that ends the trip, so the screen can show it instead of leaving.
  const summary = useMemo(
    () => (finished ? tracker.finish(outcome, Date.now()) : null),
    [finished, outcome, tracker],
  );

  // Audio session for the trip, released when it ends.
  useEffect(() => {
    void prepareAlertAudio();
    return releaseAlertAudio;
  }, []);

  // The speed limit sign, worked out here (the trip's host) so that the chime plays once however
  // many displays show the trip.
  // With no route to read it from (Drive mode, off route, rerouting), the limit comes from the
  // speed-limit packs on the phone, else from recent positions sent to the relay; only while the
  // sign is on. Route limits come from the route, as before.
  const liveLimit = useSpeedLimit(nav.fix, liveSpeedLimitWanted(nav, { showSpeedLimit }));
  // Auto mode: the packs for the state the driver is in, near or routed into.
  useSpeedLimitPackDownloads(
    showSpeedLimit ? nav.fix : undefined,
    showSpeedLimit ? nav.route?.shape : undefined,
  );
  const speedNumbers = speedReadout(nav, { units, showSpeedLimit, speedingThreshold }, liveLimit);
  const { limit, speed: currentSpeed, over, source } = speedNumbers;
  const speed = useMemo(
    () =>
      source ? { limit, speed: currentSpeed, over, source } : { limit, speed: currentSpeed, over },
    [limit, currentSpeed, over, source],
  );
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

  // The trip on the Lock Screen and in the Dynamic Island, whichever display hosts it.
  useTripLiveActivity(nav, alert, units);

  return { nav, alerts, muted, setMuted, speed, summary };
}
