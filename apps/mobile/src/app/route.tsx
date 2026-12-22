import { MAX_TRIP_STOPS, type Place, type PlannedRoutes, type ScoredRoute } from '@sightroute/core';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { RouteCard } from '../components/RouteCard';
import { RouteComparison } from '../components/RouteComparison';
import { Toggle } from '../components/Toggle';
import { useCameraIndex } from '../data/useCameraIndex';
import { strings } from '../i18n';
import { routingStrings } from '../i18n/routing';
import { AdaptiveShell } from '../layout/AdaptiveShell';
import { computeShellLayout } from '../layout/shellLayout';
import { useLayoutMode } from '../layout/useLayoutMode';
import { EMPTY_SUMMARY, fastestRoute, summarizeRouteCameras } from '../routing/cameraSummary';
import { compareRoutes, privacyForPick } from '../routing/compare';
import { requestForegroundLocation } from '../routing/location';
import { RoutePreviewMap } from '../routing/RoutePreviewMap';
import { usePlannedRoutes, type PlanError } from '../routing/usePlannedRoutes';
import { SCREENSHOT_MODE } from '../screenshot/mode';
import { takeScreenshotRequest, useScreenshotRequests } from '../screenshot/requests';
import { roadAvoidsOf, useSettings } from '../state/settings';
import { stopsKey, useTrip } from '../state/trip';
import { useTheme } from '../theme/useTheme';
import { useLanguage } from '../i18n/language';

const t = routingStrings.route;

/** The tallest the bottom panel gets on a phone, as a share of the window. */
const OVERLAY_MAX_SHARE = 0.62;
/** On a short screen (iPhone Duo folded, iPhone SE) that would cut off the route comparison. */
const SHORT_WINDOW = 720;
const OVERLAY_MAX_SHARE_SHORT = 0.74;
const NO_ROUTES: ScoredRoute[] = [];

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function Skeleton() {
  const { colors, radius, spacing, typography } = useTheme();
  const bar = (width: number | `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: 6, backgroundColor: colors.surfaceRaised }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t.loading}
      accessibilityState={{ busy: true }}
      style={{ gap: spacing.xs }}
      testID="route-skeleton"
    >
      <View style={[styles.row, { gap: spacing.xs }]}>
        <ActivityIndicator color={colors.accentText} />
        <Text style={[typography.body, { color: colors.textSecondary }]}>{t.loading}</Text>
      </View>
      {[0, 1].map((i) => (
        <View
          key={i}
          style={{
            gap: spacing.xs,
            padding: spacing.sm,
            borderRadius: radius.md,
            backgroundColor: colors.surface,
          }}
        >
          {bar('40%', 28)}
          {bar('70%', 16)}
          {bar('55%', 16)}
        </View>
      ))}
    </View>
  );
}

function PlanProblem({ error, onRetry }: { error: PlanError; onRetry: () => void }) {
  const { colors, spacing, typography } = useTheme();
  const [title, body] =
    error === 'no_route'
      ? [t.noRouteTitle, t.noRouteBody]
      : error === 'no_location'
        ? [t.noLocationTitle, t.noLocationBody]
        : [t.unavailableTitle, t.unavailableBody];

  const onTurnOnLocation = async () => {
    const granted = await requestForegroundLocation(() => Linking.openSettings());
    if (granted) onRetry();
  };

  return (
    <View style={{ gap: spacing.sm }} testID={`route-error-${error}`}>
      <View style={{ gap: spacing.xxs }} accessible accessibilityRole="alert">
        <Text style={[typography.heading, { color: colors.text }]}>{title}</Text>
        <Text style={[typography.body, { color: colors.textSecondary }]}>{body}</Text>
      </View>
      {error === 'no_location' ? (
        <Button label={t.turnOnLocation} icon="locate" onPress={onTurnOnLocation} />
      ) : null}
      {error === 'unavailable' ? (
        <Button label={t.retry} variant="secondary" onPress={onRetry} />
      ) : null}
      {error === 'no_location' ? (
        <Button label={t.retry} variant="ghost" onPress={onRetry} />
      ) : null}
    </View>
  );
}

/** The trip's stops, in order, each with earlier, later and remove buttons, then Add stop. */
function StopList({ stops }: { stops: Place[] }) {
  const { colors, radius, spacing, typography } = useTheme();
  const full = stops.length >= MAX_TRIP_STOPS;
  const { moveStop, removeStop } = useTrip.getState();
  return (
    <View style={{ gap: spacing.xxs }} testID="route-stops">
      {stops.length > 0 ? (
        <Text style={[typography.overline, styles.upper, { color: colors.textSecondary }]}>
          {t.stops}
        </Text>
      ) : null}
      {stops.map((stop, i) => (
        <View
          key={stop.id}
          style={[styles.row, { gap: spacing.xxs }]}
          testID={`route-stop-${i}`}
          accessible={false}
        >
          <View
            style={[styles.stopBadge, { backgroundColor: colors.text, borderRadius: radius.pill }]}
            accessibilityLabel={t.stopNumber(i + 1)}
          >
            <Text style={[typography.caption, { color: colors.background }]}>{i + 1}</Text>
          </View>
          <Text numberOfLines={1} style={[typography.body, styles.flex, { color: colors.text }]}>
            {stop.name}
          </Text>
          <IconButton
            icon="chevron-up"
            accessibilityLabel={t.moveStopUp(stop.name)}
            disabled={i === 0}
            onPress={() => moveStop(i, -1)}
          />
          <IconButton
            icon="chevron-down"
            accessibilityLabel={t.moveStopDown(stop.name)}
            disabled={i === stops.length - 1}
            onPress={() => moveStop(i, 1)}
          />
          <IconButton
            icon="close"
            accessibilityLabel={t.removeStop(stop.name)}
            onPress={() => removeStop(i)}
          />
        </View>
      ))}
      <Button
        label={full ? t.stopsFull : t.addStop}
        icon="pin"
        variant="ghost"
        accessibilityHint={full ? undefined : t.addStopHint}
        disabled={full}
        onPress={() => router.push('/search?stop=1')}
        testID="route-add-stop"
      />
    </View>
  );
}

/**
 * Route preview: 1–3 routes to the chosen place (through the trip's stops, if any, up to 3),
 * the stops with Add stop, a Privacy route switch, and Go. Cards sit in
 * the adaptive panel (a bottom sheet on phones, a side or lower pane on foldables and tablets),
 * the map in the rest.
 */
export default function RoutePreviewScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const destination = useTrip((s) => s.destination);

  // Opened without a destination (or it was cleared): go pick one. Only while this screen is
  // focused, so clearing the trip from a screen above this one never redirects that screen.
  useFocusEffect(
    useCallback(() => {
      if (!destination) goBack();
    }, [destination]),
  );

  // The preview owns the trip being planned: once it closes (back to search, or popped with the
  // trip after it ends) nothing of that trip is kept.
  useEffect(() => () => useTrip.getState().clear(), []);

  // `/route?privacy=1`: asked for by name ("Privacy route home"), so the switch starts on
  // whatever was last chosen. The saved choice changes only if the driver flips the switch.
  const params = useLocalSearchParams<{ privacy?: string }>();

  if (!destination) return null;
  return <RoutePreview destination={destination} privacyAsked={params.privacy === '1'} />;
}

function RoutePreview({
  destination,
  privacyAsked,
}: {
  destination: Place;
  privacyAsked: boolean;
}) {
  const { colors, radius, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const mode = useLayoutMode();
  const arrangement = computeShellLayout(mode, window, true).arrangement;
  const overlay = arrangement === 'overlay';

  const units = useSettings((s) => s.units);
  const alertTypes = useSettings((s) => s.alertTypes);
  const avoidEnforcement = useSettings((s) => s.avoidEnforcementCameras);
  const avoidTolls = useSettings((s) => s.avoidTolls);
  const avoidHighways = useSettings((s) => s.avoidHighways);
  const avoidFerries = useSettings((s) => s.avoidFerries);
  const roadAvoids = useMemo(
    () => roadAvoidsOf({ avoidTolls, avoidHighways, avoidFerries }),
    [avoidTolls, avoidHighways, avoidFerries],
  );
  // Starts from the last choice made here (or in Settings), and remembers a new one.
  const [privacy, setPrivacy] = useState(
    () => privacyAsked || useSettings.getState().privacyRouteDefault,
  );
  const stops = useTrip((s) => s.stops);
  const stopsNow = stopsKey(stops);
  // "Compare with Privacy route" with the switch off: plans the Privacy route for this preview
  // and these stops only. The switch and the saved default stay as they are; any use of the
  // switch, or a change of stops, ends it.
  const [compareFor, setCompareFor] = useState<string | null>(null);
  const compare = compareFor === stopsNow;
  // A Privacy plan costs several relay requests (Geoapify credits) for every stop, so after a
  // stop edit only the fastest route is planned. The Privacy rounds run once the driver asks:
  // with Compare, by turning the switch on, or with Go. Without stops nothing changes: with the
  // switch on, the Privacy route is planned straight away.
  const [privacyFor, setPrivacyFor] = useState(stopsNow);
  // The stops Go is waiting on a Privacy route for (see onGo below).
  const [goFor, setGoFor] = useState<string | null>(null);
  const privacyNow = stops.length === 0 || privacyFor === stopsNow;
  const onPrivacyChange = (value: boolean) => {
    setPrivacy(value);
    setCompareFor(null);
    setGoFor(null);
    if (value) setPrivacyFor(stopsNow);
    useSettings.getState().set({ privacyRouteDefault: value });
  };
  const { index } = useCameraIndex();

  // A Privacy plan is made only with the switch on (and asked for, see above) or to compare.
  const planPrivacy = (privacy && privacyNow) || compare;
  // The preview stays mounted under a trip being driven, and each stop reached changes the
  // stops: plan nothing then, or every stop would cost a full plan nobody sees.
  const navigating = useTrip((s) => s.navigating);
  // Opened from a link outside the app: plan (and send) nothing until the driver taps.
  const planOnTap = useTrip((s) => s.planOnTap);
  const {
    data: planned,
    error,
    loading,
    retry,
    stopsKey: plannedFor,
  } = usePlannedRoutes(destination, planPrivacy, undefined, stops, !navigating && !planOnTap);

  // While the Privacy route for a comparison is found, keep the fastest plan for the same stops
  // on screen.
  const fastestPlan = useRef<{ plan: PlannedRoutes; stops: string } | undefined>(undefined);
  useEffect(() => {
    if (planned?.mode === 'fastest' && plannedFor !== undefined) {
      fastestPlan.current = { plan: planned, stops: plannedFor };
    }
  }, [planned, plannedFor]);
  // If it can't be found, the fastest plan stays, with a word and a way to try again.
  const kept = fastestPlan.current?.stops === stopsNow ? fastestPlan.current.plan : undefined;
  const shownFastest = compare && (loading || error) ? kept : undefined;
  const comparing = shownFastest !== undefined && loading;
  const compareFailed = shownFastest !== undefined && !loading && error !== undefined;
  const data = shownFastest ?? planned;

  // The user's pick holds only for the plan it was made on. A new plan starts on its
  // recommendation, except a comparison asked for with the switch off, which stays on the
  // fastest route until the driver picks the other one.
  const [picked, setPicked] = useState<{ plan?: PlannedRoutes; id?: string }>({});
  const startId =
    data?.mode === 'privacy' && !privacy ? fastestRoute(data)?.id : data?.recommendedId;
  const selectedId = picked.plan === data && picked.id ? picked.id : startId;
  const select = (id: string) => setPicked({ plan: data, id });
  const comparison = useMemo(
    () => (data && data.routes.length > 0 ? compareRoutes(data, index, alertTypes) : undefined),
    [data, index, alertTypes],
  );

  const summaries = useMemo(
    () =>
      new Map((data?.routes ?? []).map((r) => [r.id, summarizeRouteCameras(r, index, alertTypes)])),
    [data, index, alertTypes],
  );
  // Cards count the cameras that alert; the map draws the ones Map layers shows.
  const mapCameraTypes = useSettings((s) => s.mapCameraTypes);
  const allSelectedHits = summaries.get(selectedId ?? '')?.hits ?? EMPTY_SUMMARY.hits;
  const selectedHits = useMemo(
    () => allSelectedHits.filter((h) => mapCameraTypes.includes(h.camera.type)),
    [allSelectedHits, mapCameraTypes],
  );

  const [panelHeight, setPanelHeight] = useState(0);
  const onPanelLayout = (e: LayoutChangeEvent) => setPanelHeight(e.nativeEvent.layout.height);

  // Every plan on screen is for the trip's stops (the planner never returns another, and the
  // fastest plan kept for a comparison is dropped with its stops), but Go checks once more: a
  // plan that misses a stop would never arrive, since arrival waits for every stop.
  const drivable = (plan: PlannedRoutes | undefined): plan is PlannedRoutes =>
    plan !== undefined &&
    (plan === kept || plannedFor === stopsNow) &&
    stopsKey(useTrip.getState().stops) === stopsNow;

  const start = (plan: PlannedRoutes, id: string) => {
    if (!drivable(plan)) return;
    const trip = useTrip.getState();
    // The plan's own record and the switch: right after a toggle the switch can be ahead of the
    // plan on screen, and reroutes must follow the plan being driven. Picking the fastest route
    // over the Privacy route, or comparing with the switch off and keeping a Privacy pick that
    // is the fastest route anyway, means reroutes don't go around cameras either.
    trip.setPlanned(plan, privacyForPick(plan, id, privacy));
    trip.selectRoute(id);
    router.push('/navigate');
  };

  // Go with the switch on through stops, while only the fastest plan is on screen (after a stop
  // edit, or with a comparison still being found or failed): the Privacy route is planned
  // first, then started. A fastest plan would turn the trip's Privacy route off.
  const goSawLoading = useRef(false);
  const goWaiting = goFor === stopsNow && privacy;
  // Any change of stops ends the wait: the same stops again later are a new choice.
  useEffect(() => setGoFor(null), [stopsNow]);
  useEffect(() => {
    if (!goWaiting) return;
    if (loading) {
      goSawLoading.current = true;
      return;
    }
    // A failure from before Go (a failed comparison being tried again) is not the answer.
    if (error) {
      if (!goSawLoading.current) return;
      // Stay on the preview, which says what went wrong and offers to try again.
      setGoFor(null);
      return;
    }
    // Until the Privacy plan is in, the planner may still answer with the fastest plan for a
    // render: keep waiting.
    if (planned?.mode !== 'privacy') return;
    setGoFor(null);
    start(planned, planned.recommendedId);
    // `start` reads the latest render's values; run only when the plan settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goWaiting, loading, planned, error]);

  const onGo = () => {
    if (!data || !selectedId) return;
    if (privacy && stops.length > 0 && data.mode === 'fastest') {
      goSawLoading.current = false;
      setPrivacyFor(stopsNow);
      setGoFor(stopsNow);
      if (compareFailed) retry();
      return;
    }
    start(data, selectedId);
  };

  // App Store screenshots only (src/screenshot): the navigation shot starts the recommended
  // route as soon as it is planned, as Go does.
  useEffect(() => {
    // The Privacy plan only: the planner can show the fastest plan for a render before it.
    if (!SCREENSHOT_MODE || loading || error || data?.mode !== 'privacy' || !selectedId) return;
    if (!drivable(data) || !useScreenshotRequests.getState().autoGo) return;
    takeScreenshotRequest('autoGo');
    start(data, selectedId);
    // `start` reads the latest render's values; run only when the plan settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, error, data, selectedId]);

  const mapInsets = {
    top: insets.top,
    bottom: overlay ? panelHeight : arrangement === 'stacked' ? 0 : insets.bottom,
    left: arrangement === 'side' ? 0 : insets.left,
    right: insets.right,
  };

  const map = (
    <RoutePreviewMap
      routes={data?.routes ?? NO_ROUTES}
      selectedId={selectedId}
      cameraHits={selectedHits}
      destination={destination}
      stops={stops}
      onSelectRoute={select}
      insets={mapInsets}
    />
  );

  let body: ReactNode;
  if (planOnTap) {
    body = (
      <View style={{ gap: spacing.sm }} testID="route-show-routes">
        <Text style={[typography.body, { color: colors.textSecondary }]}>{t.showRoutesBody}</Text>
        <Button
          label={t.showRoutes}
          icon="drive"
          onPress={() => useTrip.getState().allowPlanning()}
        />
      </View>
    );
  } else if (loading && !comparing) body = <Skeleton />;
  else if (error && !compareFailed) body = <PlanProblem error={error} onRetry={retry} />;
  else if (data) {
    body = (
      <>
        {comparison ? (
          <RouteComparison
            comparison={comparison}
            selectedId={selectedId}
            onSelect={select}
            // Without camera data a comparison has nothing to show for the request it costs.
            onCompare={
              index && data.mode === 'fastest'
                ? compareFailed
                  ? retry
                  : () => setCompareFor(stopsNow)
                : undefined
            }
            comparing={comparing}
            failed={compareFailed}
          />
        ) : null}
        <Text
          style={[typography.caption, { color: colors.textSecondary }]}
          testID="route-no-live-traffic"
        >
          {t.noLiveTraffic}
        </Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t.listLabel}
          style={{ gap: spacing.xs }}
          testID="route-options"
        >
          {data.routes.map((route) => (
            <RouteCard
              key={route.id}
              route={route}
              plan={data}
              cameras={index ? (summaries.get(route.id) ?? EMPTY_SUMMARY) : null}
              units={units}
              roadAvoids={roadAvoids}
              selected={route.id === selectedId}
              onPress={() => select(route.id)}
              testID={`route-card-${route.id}`}
            />
          ))}
        </View>
        {/* The search for a Privacy route stopped early, and the recommended card says why:
            offer to plan again. Kept outside the cards, which are radio buttons themselves. */}
        {data.degraded ? (
          <Button
            label={t.retry}
            variant="secondary"
            onPress={retry}
            testID="route-retry-degraded"
          />
        ) : null}
      </>
    );
  }

  const panel = (
    <View
      onLayout={onPanelLayout}
      style={[
        {
          backgroundColor: colors.background,
          paddingHorizontal: spacing.sm,
          paddingBottom: insets.bottom + spacing.xs,
          gap: spacing.sm,
        },
        overlay
          ? {
              maxHeight:
                window.height *
                (window.height < SHORT_WINDOW ? OVERLAY_MAX_SHARE_SHORT : OVERLAY_MAX_SHARE),
              paddingTop: spacing.sm,
              borderTopLeftRadius: radius.md + 6,
              borderTopRightRadius: radius.md + 6,
            }
          : {
              flex: 1,
              paddingTop: (arrangement === 'stacked' ? 0 : insets.top) + spacing.xs,
              paddingLeft: arrangement === 'side' ? insets.left + spacing.sm : spacing.sm,
            },
      ]}
      testID="route-panel"
    >
      <View style={[styles.row, { gap: spacing.xs }]}>
        <View style={styles.flex}>
          <Text style={[typography.overline, styles.upper, { color: colors.textSecondary }]}>
            {t.to}
          </Text>
          <Text
            accessibilityRole="header"
            numberOfLines={2}
            style={[typography.heading, { color: colors.text }]}
          >
            {destination.name}
          </Text>
          {destination.label !== destination.name ? (
            <Text numberOfLines={1} style={[typography.caption, { color: colors.textSecondary }]}>
              {destination.label}
            </Text>
          ) : null}
        </View>
        <IconButton icon="close" accessibilityLabel={strings.common.back} onPress={goBack} />
      </View>

      <StopList stops={stops} />

      <View
        style={[
          styles.toggleCard,
          { borderRadius: radius.md, backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Toggle
          label={t.privacyRoute}
          description={avoidEnforcement ? t.privacyRouteHintAll : t.privacyRouteHint}
          value={privacy}
          onValueChange={onPrivacyChange}
          testID="privacy-route-toggle"
        />
      </View>

      <ScrollView
        style={overlay ? styles.shrink : styles.flex}
        contentContainerStyle={{ gap: spacing.xs }}
        showsVerticalScrollIndicator={false}
      >
        {body}
      </ScrollView>

      <Button
        label={t.go}
        icon="drive"
        accessibilityHint={t.goHint}
        disabled={
          planOnTap || !drivable(data) || !selectedId || (loading && !comparing) || goWaiting
        }
        onPress={onGo}
        testID="route-go"
      />
    </View>
  );

  return <AdaptiveShell map={map} panel={panel} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  shrink: { flexShrink: 1, flexGrow: 0 },
  upper: { textTransform: 'uppercase' },
  stopBadge: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  toggleCard: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
});
