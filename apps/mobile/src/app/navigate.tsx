import { formatDistance, formatDuration, type Camera } from '@sightroute/core';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AlertCard } from '../alerts/AlertCard';
import { nearestCameraAhead } from '../alerts/nearest';
import type { ActiveAlert } from '../alerts/useCameraAlerts';
import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { useCameraIndex } from '../data/useCameraIndex';
import { drivingStrings } from '../i18n/driving';
import { navStrings } from '../i18n/nav';
import { AdaptiveShell } from '../layout/AdaptiveShell';
import { computeShellLayout } from '../layout/shellLayout';
import { useLayoutMode } from '../layout/useLayoutMode';
import { guidanceSizes } from '../nav/guidanceSizes';
import { ManeuverBanner } from '../nav/ManeuverBanner';
import { SpeedLimitSign } from '../nav/SpeedLimitSign';
import { TripSummaryCard } from '../nav/TripSummaryCard';
import type { TripSummary } from '../nav/tripSummary';
import type { SpeedReadout } from '../nav/speedReadout';
import { NavMap } from '../nav/NavMap';
import { shareEta } from '../nav/shareEta';
import { formatArrivalTime, TripBar, type TripStat } from '../nav/TripBar';
import { tripTimes } from '../nav/tripTimes';
import { TurnList } from '../nav/TurnList';
import { useTripHub } from '../nav/tripHub';
import { useNearbyCameras } from '../nav/useNearbyCameras';
import type { Navigation } from '../nav/useNavigation';
import { useTripSession } from '../nav/useTripSession';
import { useAutoDriveStopper } from '../nav/useAutoDrive';
import { bannerManeuver } from '../nav/guidance';
import { ParkingOffer } from '../nav/ParkingOffer';
import { useSettings } from '../state/settings';
import { useTheme } from '../theme/useTheme';
import { useLanguage } from '../i18n/language';

const KEEP_AWAKE_TAG = 'sightroute-trip';
/** Size of the floating mute and recenter buttons. */
const CONTROL_SIZE = 56;
/** How long the note about an unfinished Privacy reroute stays up. */
const DEGRADED_NOTE_MS = 12_000;
/** How long "Arrived at <stop> · on to <next>" stays up after a stop is reached. */
const STOP_NOTE_MS = 15_000;

function leave(): void {
  if (router.canDismiss()) router.dismissTo('/');
  else router.replace('/');
}

function formatSpeed(speedMps: number | undefined, units: 'imperial' | 'metric'): string {
  if (speedMps === undefined || !Number.isFinite(speedMps)) return '--';
  return String(Math.round(speedMps * (units === 'imperial' ? 2.236936 : 3.6)));
}

/**
 * Turn-by-turn navigation (`/navigate`), Drive mode (`/navigate?mode=drive`; `&auto=1` when it
 * started on its own because the phone is moving at driving speed), and the phone's view of a
 * trip started in the car (`/navigate?mode=carplay`).
 */
export default function NavigateScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const params = useLocalSearchParams<{ mode?: string; auto?: string }>();
  if (params.mode === 'carplay') return <CarTripScreen />;
  const mode = params.mode === 'drive' ? 'drive' : 'route';
  const auto = mode === 'drive' && params.auto === '1';
  // A different mode is a different trip: start from scratch.
  return <TripScreen key={mode} mode={mode} auto={auto} />;
}

/** A trip started on the phone: this screen runs it. */
function TripScreen({ mode, auto = false }: { mode: 'route' | 'drive'; auto?: boolean }) {
  // The phone is taking over: a trip the car was running ends here. Its location stream is
  // replaced by this trip's, never left running beside it.
  useEffect(() => useTripHub.getState().endCarTrip(), []);
  const trip = useTripSession(mode, 'phone');
  // A Drive that started on its own ends on its own once parked: straight back to the map,
  // quietly, with no summary to dismiss. Ended by hand, it goes as any other trip.
  useAutoDriveStopper(trip.nav.fix, leave);
  return (
    <TripView
      mode={mode}
      auto={auto}
      nav={trip.nav}
      alert={trip.alerts.alert}
      onDismissAlert={trip.alerts.dismiss}
      muted={trip.muted}
      onMuted={trip.setMuted}
      speed={trip.speed}
      summary={trip.summary}
    />
  );
}

/** A trip started in the car: CarPlay runs it and this screen shows it. */
function CarTripScreen() {
  const view = useTripHub((s) => (s.view?.host === 'carplay' ? s.view : null));
  const running = useTripHub((s) => s.carTrip !== null);
  // Nothing to show (the trip ended in the car, or this screen was opened without one).
  useEffect(() => {
    if (!running) leave();
  }, [running]);
  if (!view) return <View style={styles.fill} testID="car-trip-waiting" />;
  return (
    <TripView
      mode={view.mode}
      nav={view.nav}
      alert={view.alert}
      onDismissAlert={view.dismissAlert}
      muted={view.muted}
      onMuted={view.setMuted}
      speed={view.speed}
    />
  );
}

interface TripViewProps {
  mode: 'route' | 'drive';
  /** Drive mode started on its own: the header says why. */
  auto?: boolean;
  nav: Navigation;
  alert: ActiveAlert | null;
  onDismissAlert: () => void;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  /** The speed limit sign's numbers, from the trip's host. */
  speed?: SpeedReadout;
  /** Set once the trip this screen runs has ended: shown as a card before leaving. */
  summary?: TripSummary | null;
}

function TripView({
  mode,
  auto = false,
  nav,
  alert,
  onDismissAlert,
  muted,
  onMuted,
  speed,
  summary,
}: TripViewProps) {
  const theme = useTheme();
  const { colors, spacing, typography, radius } = theme;
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const layoutMode = useLayoutMode();
  const shell = computeShellLayout(layoutMode, window, true);
  const arrangement = shell.arrangement;
  const wide = arrangement !== 'overlay';

  const units = useSettings((s) => s.units);
  const alertTypes = useSettings((s) => s.alertTypes);
  // The trip map draws the Map layers choice; alerts and the next-camera readout use alertTypes.
  const mapCameraTypes = useSettings((s) => s.mapCameraTypes);
  const keepAwake = useSettings((s) => s.keepAwake);
  const largeGuidance = useSettings((s) => s.largeGuidance);
  const creditsLeft = Math.max(insets.left, spacing.xs);
  // Clear of the mute and recenter column.
  const creditsRight = Math.max(insets.right, spacing.sm) + CONTROL_SIZE + spacing.xs;
  // The banner, alert and sign float over the map pane; on wide screens the bar is in the panel.
  const panelWidth =
    shell.panel?.type === 'frame' ? shell.panel.rect.width : (shell.panel?.width ?? 0);
  const sizes = useMemo(
    () =>
      guidanceSizes(largeGuidance, {
        mapWidth: shell.map.width,
        mapHeight: shell.map.height,
        barWidth: wide ? panelWidth : shell.map.width,
        fontScale: window.fontScale,
        topInset: arrangement === 'stacked' ? 0 : insets.top,
        barCovers: !wide,
        creditsInset: creditsLeft + creditsRight,
      }),
    [
      largeGuidance,
      shell.map.width,
      shell.map.height,
      wide,
      panelWidth,
      window.fontScale,
      arrangement,
      insets.top,
      creditsLeft,
      creditsRight,
    ],
  );

  const { index, status: cameraStatus } = useCameraIndex();
  const [following, setFollowing] = useState(true);
  const [barHeight, setBarHeight] = useState(0);
  const [topHeight, setTopHeight] = useState(0);
  const navRoute = nav.route;

  // The "couldn't finish" note after a reroute is shown briefly, not for the rest of the trip.
  const [showDegraded, setShowDegraded] = useState(false);
  useEffect(() => {
    if (!nav.rerouteDegraded) return undefined;
    setShowDegraded(true);
    const timer = setTimeout(() => setShowDegraded(false), DEGRADED_NOTE_MS);
    return () => {
      clearTimeout(timer);
      setShowDegraded(false);
    };
  }, [nav.rerouteDegraded, navRoute]);
  const tripRunning = nav.status === 'starting' || nav.status === 'active';

  // Each stop reached gets a note for a while; guidance has already moved on to the next leg.
  const [showStopNote, setShowStopNote] = useState(false);
  useEffect(() => {
    if (nav.stopsReached === 0) return undefined;
    setShowStopNote(true);
    const timer = setTimeout(() => setShowStopNote(false), STOP_NOTE_MS);
    return () => {
      clearTimeout(timer);
      setShowStopNote(false);
    };
  }, [nav.stopsReached]);

  // Keep the screen on while a trip is running, if the user wants that.
  useEffect(() => {
    if (!keepAwake || !tripRunning) return undefined;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [keepAwake, tripRunning]);

  // Ended by the user: back to the map, after the trip summary when there is one.
  const hasSummary = summary != null;
  useEffect(() => {
    if (nav.status === 'ended' && !hasSummary) leave();
  }, [nav.status, hasSummary]);

  const confirmEnd = useCallback(() => {
    const c = navStrings.endConfirm;
    Alert.alert(mode === 'drive' ? c.driveTitle : c.title, c.body, [
      { text: c.cancel, style: 'cancel' },
      {
        text: mode === 'drive' ? c.driveConfirm : c.confirm,
        style: 'destructive',
        onPress: nav.end,
      },
    ]);
  }, [mode, nav.end]);

  const onUserPan = useCallback(() => setFollowing(false), []);
  const onTopLayout = useCallback(
    (e: LayoutChangeEvent) => setTopHeight(Math.round(e.nativeEvent.layout.height)),
    [],
  );
  const onBarLayout = useCallback(
    (e: LayoutChangeEvent) => setBarHeight(Math.round(e.nativeEvent.layout.height)),
    [],
  );

  const position = nav.progress?.snapped ?? nav.fix;
  const mapCameras = useNearbyCameras(index, position, mapCameraTypes);
  const nextCamera = useMemo(
    () =>
      mode === 'drive' && index && nav.fix
        ? nearestCameraAhead(index, nav.fix, nav.heading, alertTypes)
        : null,
    [mode, index, nav.fix, nav.heading, alertTypes],
  );

  if (nav.status === 'error') {
    return <TripError error={nav.error ?? 'unavailable'} />;
  }

  const nextStop = nav.stops[0];
  const maneuver =
    nav.route && nav.progress && nav.progress.maneuverIndex >= 0
      ? bannerManeuver(nav.route, nav.progress.maneuverIndex, nav.tripStops)
      : undefined;
  const nextManeuver =
    nav.route && nav.progress && nav.progress.maneuverIndex >= 0
      ? bannerManeuver(nav.route, nav.progress.maneuverIndex + 1, nav.tripStops)
      : undefined;

  const reachedNote =
    showStopNote && nav.lastStop
      ? navStrings.status.stopReached(
          nav.lastStop.name,
          (nextStop ?? nav.destination)?.name ?? navStrings.banner.arriving,
        )
      : null;
  const statusText = nav.rerouting
    ? navStrings.status.rerouting
    : reachedNote
      ? reachedNote
      : nav.rerouteUnavailable
        ? navStrings.status.rerouteUnavailable
        : showDegraded
          ? navStrings.status.rerouteDegraded
          : cameraStatus === 'error'
            ? navStrings.status.camerasUnavailable
            : !index
              ? navStrings.status.camerasLoading
              : nav.weakSignal
                ? navStrings.status.weakGps
                : null;

  const stats = tripStats(mode, nav, units, nextCamera);
  // With neither a limit nor a speed there is nothing to draw, and no gap to keep above the credits.
  const signShown =
    speed !== undefined &&
    (speed.limit !== null || speed.speed !== null) &&
    !(alert && sizes.speed.hideWithAlert);
  const covered = summary != null || nav.status === 'arrived';
  // In the overlay arrangement the trip bar covers the bottom of the map.
  const mapBottomCover = wide ? insets.bottom : barHeight;

  const map = (
    <View style={styles.fill}>
      <NavMap
        scheme={theme.scheme}
        route={nav.route}
        fix={nav.fix}
        progress={nav.progress}
        offRoute={nav.offRoute}
        heading={nav.heading}
        maneuverType={maneuver?.type}
        cameras={mapCameras}
        highlightedCameraId={alert?.camera.id}
        following={following}
        onUserPan={onUserPan}
        padding={{ top: topHeight + insets.top, bottom: mapBottomCover }}
        attributionInsets={{ left: creditsLeft, right: creditsRight }}
        // A Drive has no route, so nothing on its map comes from openrouteservice.
        creditBackupRouting={mode === 'route' && sizes.credits.backupRouting}
        creditsMaxScale={sizes.credits.maxScale}
        aboveCredits={
          signShown ? (
            <View style={{ marginLeft: Math.max(insets.left, spacing.sm) - creditsLeft }}>
              <SpeedLimitSign readout={speed} units={units} sizes={sizes.speed} />
            </View>
          ) : null
        }
        visibleTypes={mapCameraTypes}
        stops={mode === 'route' ? nav.stops : undefined}
        firstStopNumber={nav.stopsReached + 1}
      />

      <View
        pointerEvents="box-none"
        style={[
          styles.top,
          {
            paddingTop: (arrangement === 'stacked' ? 0 : insets.top) + spacing.xs,
            paddingLeft: Math.max(insets.left, spacing.xs),
            paddingRight: Math.max(insets.right, spacing.xs),
            gap: spacing.xs,
          },
        ]}
      >
        <View onLayout={onTopLayout} pointerEvents="box-none" style={{ gap: spacing.xs }}>
          {mode === 'route' ? (
            <>
              <ManeuverBanner
                maneuver={maneuver}
                next={nextManeuver}
                distanceMeters={nav.progress?.distanceToManeuverMeters}
                units={units}
                sizes={sizes.banner}
              />
              {nextStop ? (
                <View
                  style={[
                    styles.status,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: radius.pill,
                      paddingHorizontal: spacing.sm,
                      paddingVertical: spacing.xxs,
                    },
                  ]}
                  testID="trip-next-stop"
                >
                  <Text numberOfLines={1} style={[typography.caption, { color: colors.text }]}>
                    {navStrings.nextStop(nextStop.name)}
                  </Text>
                </View>
              ) : null}
            </>
          ) : (
            <View
              style={[
                styles.driveHeader,
                {
                  backgroundColor: colors.surface,
                  borderRadius: radius.md,
                  padding: spacing.sm,
                },
              ]}
              accessible
              accessibilityRole="header"
              testID="drive-header"
            >
              <Text style={[typography.heading, { color: colors.text }]}>
                {navStrings.drive.title}
              </Text>
              <Text
                style={[typography.body, { color: colors.textSecondary }]}
                testID={auto ? 'drive-auto-note' : undefined}
              >
                {auto ? navStrings.drive.autoSubtitle : navStrings.drive.subtitle}
              </Text>
            </View>
          )}
          {statusText ? (
            <View
              style={[
                styles.status,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: radius.pill,
                  paddingHorizontal: spacing.sm,
                  paddingVertical: spacing.xxs,
                },
              ]}
              accessibilityLiveRegion="polite"
              testID="trip-status"
            >
              <Text style={[typography.caption, { color: colors.text }]}>{statusText}</Text>
            </View>
          ) : null}
        </View>
        {alert ? (
          <AlertCard alert={alert} units={units} onDismiss={onDismissAlert} sizes={sizes.alert} />
        ) : null}
      </View>

      <View
        pointerEvents="box-none"
        style={[
          styles.controls,
          {
            right: Math.max(insets.right, spacing.sm),
            bottom: mapBottomCover + spacing.sm,
            gap: spacing.xs,
          },
        ]}
      >
        <IconButton
          icon={muted ? 'volume-off' : 'volume'}
          variant="floating"
          size={CONTROL_SIZE}
          selected={muted}
          accessibilityLabel={muted ? navStrings.controls.unmute : navStrings.controls.mute}
          onPress={() => onMuted(!muted)}
          testID="mute-button"
        />
        {mode === 'route' && nav.destination && tripRunning ? (
          <IconButton
            icon="share"
            variant="floating"
            size={CONTROL_SIZE}
            accessibilityLabel={drivingStrings.share.button}
            accessibilityHint={drivingStrings.share.buttonHint}
            onPress={() => {
              const destination = nav.destination;
              if (!destination) return;
              shareEta(
                destination,
                nav.progress?.remainingSeconds ?? nav.route?.durationSeconds ?? 0,
              );
            }}
            testID="share-eta-button"
          />
        ) : null}
        {!following ? (
          <IconButton
            icon="locate"
            variant="accent"
            size={CONTROL_SIZE}
            accessibilityLabel={navStrings.controls.recenter}
            onPress={() => setFollowing(true)}
            testID="recenter-button"
          />
        ) : null}
      </View>
    </View>
  );

  const bar = (
    <TripBar
      stats={stats}
      onEnd={confirmEnd}
      endLabel={
        mode === 'drive' ? navStrings.tripBar.endDriveLabel : navStrings.tripBar.endTripLabel
      }
      bottomInset={insets.bottom}
      sizes={sizes.tripBar}
    />
  );

  const panel = wide ? (
    <View
      style={[
        styles.fill,
        {
          backgroundColor: colors.background,
          paddingTop: (arrangement === 'stacked' ? 0 : insets.top) + spacing.sm,
        },
      ]}
      testID="trip-panel"
    >
      {nav.route ? (
        <TurnList
          route={nav.route}
          progress={nav.progress}
          units={units}
          tripStops={nav.tripStops}
        />
      ) : (
        <View style={[styles.fill, { padding: spacing.sm, gap: spacing.xs }]}>
          <Text style={[typography.heading, { color: colors.text }]}>{navStrings.drive.title}</Text>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {nextCamera
              ? navStrings.drive.cameraIn(
                  navStrings.cameraNames[nextCamera.camera.type],
                  formatDistance(nextCamera.distanceMeters, units),
                )
              : navStrings.drive.noCameraAhead}
          </Text>
        </View>
      )}
      {bar}
    </View>
  ) : (
    <View onLayout={onBarLayout}>{bar}</View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]} testID="navigate-screen">
      {/* Behind the summary or arrived sheet, the trip is hidden from screen readers:
          accessibilityViewIsModal on the sheet only works on iOS. */}
      <View
        style={styles.fill}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}
        testID="trip-behind-sheet"
      >
        <AdaptiveShell map={map} panel={panel} />
      </View>
      {summary ? (
        <TripSummaryCard
          summary={summary}
          units={units}
          onDone={leave}
          footer={
            summary.outcome === 'arrived' && nav.destination ? (
              <ParkingOffer at={nav.fix ?? nav.destination} />
            ) : null
          }
        />
      ) : nav.status === 'arrived' ? (
        <View style={[styles.scrim, { backgroundColor: colors.overlay }]}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderTopLeftRadius: radius.md,
                borderTopRightRadius: radius.md,
                padding: spacing.md,
                paddingBottom: spacing.md + insets.bottom,
                gap: spacing.sm,
              },
            ]}
            accessibilityViewIsModal
            testID="arrived-sheet"
          >
            <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
              {navStrings.arrived.title}
            </Text>
            {nav.destination ? (
              <Text style={[typography.body, { color: colors.textSecondary }]}>
                {navStrings.arrived.body(nav.destination.name)}
              </Text>
            ) : null}
            {nav.destination ? <ParkingOffer at={nav.fix ?? nav.destination} /> : null}
            <Button label={navStrings.arrived.done} onPress={leave} testID="arrived-done" />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function tripStats(
  mode: 'route' | 'drive',
  nav: Navigation,
  units: 'imperial' | 'metric',
  nextCamera: { camera: Camera; distanceMeters: number } | null,
): TripStat[] {
  const t = navStrings.tripBar;
  const d = navStrings.drive;
  if (mode === 'drive') {
    const speed = formatSpeed(nav.fix?.speed, units);
    const unit = d.speedUnit[units];
    return [
      {
        label: unit,
        value: speed,
        accessibilityLabel: d.speedLabel(speed, unit),
        testID: 'drive-speed',
      },
      {
        label: d.nextCamera,
        value: nextCamera ? formatDistance(nextCamera.distanceMeters, units) : '—',
        accessibilityLabel: nextCamera
          ? d.cameraIn(
              navStrings.cameraNames[nextCamera.camera.type],
              formatDistance(nextCamera.distanceMeters, units),
            )
          : d.noCameraAhead,
        testID: 'drive-next-camera',
      },
    ];
  }
  const remainingSeconds = nav.progress?.remainingSeconds ?? nav.route?.durationSeconds ?? 0;
  const remainingMeters = nav.progress?.remainingMeters ?? nav.route?.distanceMeters ?? 0;
  // The same minutes as CarPlay's panel (`tripTimes`).
  const times = tripTimes(Date.now(), remainingSeconds);
  return [
    {
      label: t.arrival,
      value: formatArrivalTime(times.arrivalMs, 0),
      testID: 'trip-eta',
    },
    { label: t.timeLeft, value: formatDuration(times.secondsLeft), testID: 'trip-time-left' },
    {
      label: t.distanceLeft,
      value: formatDistance(remainingMeters, units),
      testID: 'trip-distance-left',
    },
  ];
}

function TripError({ error }: { error: 'permission' | 'unavailable' | 'no_route' }) {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const e = navStrings.errors;
  const title =
    error === 'permission'
      ? e.permissionTitle
      : error === 'no_route'
        ? e.noRouteTitle
        : e.locationTitle;
  const body =
    error === 'permission'
      ? e.permissionBody
      : error === 'no_route'
        ? e.noRouteBody
        : e.locationBody;
  return (
    <View
      style={[
        styles.fill,
        styles.error,
        {
          backgroundColor: colors.background,
          padding: spacing.md,
          paddingTop: insets.top + spacing.md,
          paddingBottom: insets.bottom + spacing.md,
          gap: spacing.sm,
        },
      ]}
      testID="trip-error"
    >
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
        {title}
      </Text>
      <Text style={[typography.body, { color: colors.textSecondary }]}>{body}</Text>
      {error === 'permission' ? (
        <Button
          label={e.openSettings}
          onPress={() => {
            Linking.openSettings().catch(() => undefined);
          }}
        />
      ) : null}
      <Button label={e.back} variant="secondary" onPress={leave} testID="trip-error-back" />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  driveHeader: {
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  status: { alignSelf: 'center', borderWidth: StyleSheet.hairlineWidth },
  controls: { position: 'absolute', alignItems: 'center' },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
  },
  sheet: {},
  error: { justifyContent: 'center' },
});
