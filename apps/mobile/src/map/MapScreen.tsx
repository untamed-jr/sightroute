import {
  Camera as MapCamera,
  Map as MapView,
  NativeUserLocation,
  type CameraRef,
  type LngLat,
  type MapRef,
  type ViewState,
} from '@maplibre/maplibre-react-native';
import type { BBox, Camera, CameraIndex, CameraType } from '@sightroute/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '../components/IconButton';
import { useCameraIndex } from '../data/useCameraIndex';
import { mapStrings } from '../i18n/map';
import { AdaptiveShell } from '../layout/AdaptiveShell';
import { computeShellLayout } from '../layout/shellLayout';
import { useLayoutMode } from '../layout/useLayoutMode';
import { screenshotCamera } from '../screenshot/camera';
import { SCREENSHOT_MODE } from '../screenshot/mode';
import { takeScreenshotRequest } from '../screenshot/requests';
import { useParking, activeSpot, spotToPlace } from '../state/parking';
import { useSettings } from '../state/settings';
import { useTrip } from '../state/trip';
import { useTheme } from '../theme/useTheme';
import { CameraDetailSheet } from './CameraDetailSheet';
import { CameraLayer } from './CameraLayer';
import {
  bboxFromBounds,
  countNearby,
  needsRefeed,
  selectHeat,
  selectPins,
  WEDGE_MIN_ZOOM,
  type HeatPointFeature,
  type HeatSelection,
  type ViewportSelection,
} from './cameraFeatures';
import { LayersSheet } from './LayersSheet';
import { NearbyPanel } from './NearbyPanel';
import { useRecenterRequests } from './recenterRequests';
import { ParkingLayer } from './ParkingLayer';
import { SpotPinLayer } from './SpotPinLayer';
import { GoneReportSheet, ParkingSheet, SpotSheet } from './SpotSheets';
import { reportStrings } from '../i18n/report';
import { Attribution, LocationBanner, NearbyBadge, SearchBar } from './overlays';
import { MAP_STYLES, US_CENTER, US_ZOOM, USER_ZOOM } from './styles';
import { reportNearbyCount } from '../widgets/sync';
import { useSpeedLimitPackDownloads } from '../speedLimits/useSpeedLimit';
import { useUserLocation } from './useUserLocation';
import { useAutoDriveStarter } from '../nav/useAutoDrive';
import { useTripHub } from '../nav/tripHub';

interface Feed {
  index: CameraIndex;
  types: readonly CameraType[];
  /** The heat map was on: the pins are left out while it hides them. */
  heatmap: boolean;
  selection: ViewportSelection;
}

interface HeatFeed {
  index: CameraIndex;
  types: readonly CameraType[];
  selection: HeatSelection;
}

const EASE_MS = 600;
const NO_HEAT: HeatPointFeature[] = [];
/** The share of the screen the spot sheet covers; the pin is kept in the part above it. */
const SPOT_SHEET_SHARE = 0.7;
/** Zoom of the camera-detail screenshot (screenshot mode only). */
const SCREENSHOT_CAMERA_ZOOM = 16.5;

interface LatLon {
  lat: number;
  lon: number;
}

function openSearch() {
  router.push('/search');
}

function openSettings() {
  router.push('/settings');
}

/**
 * Opens Drive mode because the phone is moving at driving speed (automatic driving alerts). The
 * trip screen sets and clears `driving` for as long as it runs.
 */
function startAutoDrive() {
  router.push({ pathname: '/navigate', params: { mode: 'drive', auto: '1' } });
}

/**
 * The map home: a full-bleed map of cameras around the user, with search, layers and recenter.
 * On wide and unfolded screens a side panel lists nearby cameras and quick actions. Driving off
 * with the map open starts the camera alerts on their own (Settings: Automatic driving alerts).
 */
export function MapScreen() {
  const { colors, scheme, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const mode = useLayoutMode();
  const wide = computeShellLayout(mode, window, true).arrangement !== 'overlay';
  const mapRect = computeShellLayout(mode, window, wide).map;

  const { index } = useCameraIndex();
  // Drawn on the map and counted nearby: the Map layers choice, never the alert types.
  const types = useSettings((s) => s.mapCameraTypes);
  const heatmap = useSettings((s) => s.mapHeatmap);
  const units = useSettings((s) => s.units);
  const autoDrive = useSettings((s) => s.autoDriveAlerts) && !SCREENSHOT_MODE;
  const location = useUserLocation({ speed: autoDrive });
  const position = location.position;

  // Automatic driving alerts: only while this map is the screen in front and no trip is running.
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const tripRunning = useTrip((s) => s.navigating || s.driving);
  const carTrip = useTripHub((s) => s.carTrip !== null);
  useAutoDriveStarter(location.fix, {
    enabled: autoDrive,
    allowed: focused && !tripRunning && !carTrip,
    onStart: startAutoDrive,
  });
  // Offline speed limits, auto mode: the pack for the state the phone is in (Wi-Fi only by
  // default), so it is there before the drive. Only while the speed limit sign is on.
  const showSpeedLimit = useSettings((s) => s.showSpeedLimit);
  useSpeedLimitPackDownloads(showSpeedLimit ? position : undefined);

  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const [view, setView] = useState<{ bbox: BBox; zoom: number } | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [heatFeed, setHeatFeed] = useState<HeatFeed | null>(null);
  const [following, setFollowing] = useState(false);
  const [selected, setSelected] = useState<Camera | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  // Where a camera report goes, and where "I parked here" saves. The same point after a long
  // press; from the pin button, the report goes at the middle of the map and parking uses GPS.
  const [spotAt, setSpotAt] = useState<{ report: LatLon; park: LatLon } | null>(null);
  const [goneCamera, setGoneCamera] = useState<Camera | null>(null);
  const [parkingOpen, setParkingOpen] = useState(false);
  const savedSpot = useParking((s) => s.spot);
  const parking = activeSpot(savedSpot, Date.now());
  const centeredOnUser = useRef(false);

  // Feed the layer only the cameras around the view, and only when the view leaves that area.
  useEffect(() => {
    if (!index || !view) return;
    setFeed((prev) =>
      prev &&
      prev.index === index &&
      prev.types === types &&
      prev.heatmap === heatmap &&
      !needsRefeed(prev.selection, view.bbox, view.zoom)
        ? prev
        : {
            index,
            types,
            heatmap,
            selection: selectPins(index, view.bbox, view.zoom, types, heatmap),
          },
    );
  }, [index, view, types, heatmap]);

  // The heat map is fed the same way, from its own coarser selection, and only while it is on.
  useEffect(() => {
    if (!heatmap || !index || !view) return;
    setHeatFeed((prev) =>
      prev &&
      prev.index === index &&
      prev.types === types &&
      !needsRefeed(prev.selection, view.bbox, view.zoom)
        ? prev
        : { index, types, selection: selectHeat(index, view.bbox, view.zoom, types) },
    );
  }, [heatmap, index, view, types]);
  const heat = (heatmap ? heatFeed?.selection.aggregates : undefined) ?? NO_HEAT;

  // A parking spot clears itself after 7 days.
  useEffect(() => {
    useParking.getState().prune();
  }, []);

  const openSpotSheet = (report: LatLon, park: LatLon = report) => {
    setSelected(null);
    setLayersOpen(false);
    setSpotAt({ report, park });
    // Bring the pin above the sheet, which covers the lower part of the map. Padding is in
    // screen space, so this holds however the map is rotated.
    setFollowing(false);
    cameraRef.current?.easeTo({
      center: [report.lon, report.lat],
      padding: { bottom: Math.round(window.height * SPOT_SHEET_SHARE) },
      duration: EASE_MS,
    });
  };

  const closeSpotSheet = () => {
    if (spotAt) {
      cameraRef.current?.easeTo({
        center: [spotAt.report.lon, spotAt.report.lat],
        padding: { bottom: 0 },
        duration: EASE_MS,
      });
    }
    setSpotAt(null);
  };

  const openSpotSheetFromButton = () => {
    if (!view) return;
    const center = {
      lat: (view.bbox.minLat + view.bbox.maxLat) / 2,
      lon: (view.bbox.minLon + view.bbox.maxLon) / 2,
    };
    // A report must never land on the user's own location by surprise: it is public.
    openSpotSheet(center, position ? { lat: position.lat, lon: position.lon } : center);
  };

  const routeToParking = () => {
    if (!parking) return;
    setParkingOpen(false);
    useTrip.getState().setDestination(spotToPlace(parking));
    router.push('/route');
  };

  const showUser = useCallback(
    (zoom?: number) => {
      if (!position) return;
      cameraRef.current?.easeTo({
        center: [position.lon, position.lat],
        zoom: zoom ?? Math.max(view?.zoom ?? USER_ZOOM, USER_ZOOM),
        duration: EASE_MS,
      });
      setFollowing(true);
    },
    [position, view?.zoom],
  );

  // "Show cameras near me" (Siri, Shortcuts): back to the driver, however the map was left.
  const recenterRequests = useRecenterRequests((s) => s.count);
  const handledRecenter = useRef(recenterRequests);
  useEffect(() => {
    if (handledRecenter.current === recenterRequests || !mapReady || !position) return;
    handledRecenter.current = recenterRequests;
    showUser(USER_ZOOM);
  }, [recenterRequests, mapReady, position, showUser]);

  // Follow the user once their first position arrives and the map can move.
  useEffect(() => {
    if (!mapReady || !position || centeredOnUser.current || !cameraRef.current) return;
    centeredOnUser.current = true;
    showUser(USER_ZOOM);
  }, [mapReady, position, showUser]);

  // App Store screenshots only (src/screenshot): the scene asks for a camera to be open, or for
  // a wider view. Done after the first centering above has settled, once.
  const screenshotDone = useRef(false);
  useEffect(() => {
    if (!SCREENSHOT_MODE || screenshotDone.current || !mapReady || !position || !index) return;
    screenshotDone.current = true;
    const at = { lat: position.lat, lon: position.lon };
    // Not cleared when the position moves on: it must run once whatever happens next.
    setTimeout(() => {
      const zoom = takeScreenshotRequest('zoom');
      if (zoom !== null) {
        setFollowing(false);
        cameraRef.current?.easeTo({ center: [at.lon, at.lat], zoom, duration: EASE_MS });
      }
      const camera = takeScreenshotRequest('selectCamera')
        ? screenshotCamera(index, at)
        : undefined;
      if (camera) {
        setFollowing(false);
        setLayersOpen(false);
        setSelected(camera);
        // Keep the pin above the sheet.
        cameraRef.current?.easeTo({
          center: [camera.lon, camera.lat],
          zoom: SCREENSHOT_CAMERA_ZOOM,
          padding: { bottom: Math.round(window.height * 0.45) },
          duration: EASE_MS,
        });
      }
    }, EASE_MS * 2);
  }, [mapReady, position, index, window.height]);

  const onViewState = (state: ViewState) =>
    setView({ bbox: bboxFromBounds(state.bounds), zoom: state.zoom });

  const zoomInAt = (center: LngLat) => {
    setFollowing(false);
    cameraRef.current?.easeTo({ center, zoom: (view?.zoom ?? US_ZOOM) + 2, duration: EASE_MS });
  };

  const selectCamera = (camera: Camera) => {
    setLayersOpen(false);
    setSelected(camera);
  };

  const recenter = () => {
    if (location.permission === 'granted' && position) showUser();
    else void location.request();
  };

  const nearby = useMemo(
    () => (index && position ? countNearby(index, position, types) : undefined),
    [index, position, types],
  );

  // The widgets show the same count. Only the number leaves this screen, never the position.
  useEffect(() => reportNearbyCount(nearby), [nearby]);

  const granted = location.permission === 'granted';
  const edge = {
    top: mapRect.y === 0 ? insets.top : 0,
    bottom: mapRect.y + mapRect.height >= window.height ? insets.bottom : 0,
    left: mapRect.x === 0 ? insets.left : 0,
    right: mapRect.x + mapRect.width >= window.width ? insets.right : 0,
  };
  const side = spacing.sm;

  const map = (
    <View style={styles.fill} testID="map-home">
      <MapView
        ref={mapRef}
        style={styles.fill}
        mapStyle={MAP_STYLES[scheme]}
        attribution={false}
        logo={false}
        compass
        compassPosition={{ top: edge.top + 128, right: edge.right + side }}
        tintColor={colors.accent}
        onDidFinishLoadingMap={() => {
          setMapReady(true);
          mapRef.current
            ?.getViewState()
            .then(onViewState)
            .catch(() => undefined);
        }}
        onRegionDidChange={(e) => onViewState(e.nativeEvent)}
        onPress={() => setSelected(null)}
        onLongPress={(e) => {
          const [lon, lat] = e.nativeEvent.lngLat;
          openSpotSheet({ lat, lon });
        }}
        testID="map-view"
      >
        <MapCamera
          ref={cameraRef}
          initialViewState={{ center: [US_CENTER.lon, US_CENTER.lat], zoom: US_ZOOM }}
          trackUserLocation={following ? 'default' : undefined}
          onTrackUserLocationChange={(e) => {
            if (!e.nativeEvent.trackUserLocation) setFollowing(false);
          }}
        />
        {feed ? (
          <CameraLayer
            cameras={feed.selection.cameras}
            aggregates={feed.selection.aggregates}
            visibleTypes={types}
            showWedges={(view?.zoom ?? 0) >= WEDGE_MIN_ZOOM - 0.5}
            onPress={selectCamera}
            onPressCluster={zoomInAt}
            heat={heat}
            heatmap={heatmap}
          />
        ) : null}
        {parking ? (
          <ParkingLayer
            spot={parking}
            onPress={() => {
              setSelected(null);
              setParkingOpen(true);
            }}
          />
        ) : null}
        {spotAt ? <SpotPinLayer lat={spotAt.report.lat} lon={spotAt.report.lon} /> : null}
        {granted ? <NativeUserLocation /> : null}
      </MapView>

      <View
        pointerEvents="box-none"
        style={[
          styles.top,
          {
            top: edge.top + spacing.xs,
            left: edge.left + side,
            right: edge.right + side,
            gap: spacing.xs,
          },
        ]}
      >
        <View style={[styles.row, { gap: spacing.xs }]} pointerEvents="box-none">
          {wide ? (
            <View style={styles.fill} pointerEvents="none" />
          ) : (
            <View style={styles.fill}>
              <SearchBar onPress={openSearch} />
            </View>
          )}
          <IconButton
            icon="settings"
            variant="floating"
            accessibilityLabel={mapStrings.settings}
            onPress={openSettings}
            testID="map-settings"
          />
        </View>
        {nearby !== undefined ? <NearbyBadge count={nearby} units={units} /> : null}
        {location.permission === 'denied' ? <LocationBanner onEnable={location.request} /> : null}
      </View>

      <View
        pointerEvents="box-none"
        style={[
          styles.bottom,
          {
            bottom: edge.bottom + side,
            left: edge.left + side,
            right: edge.right + side,
            gap: spacing.sm,
          },
        ]}
      >
        <View style={styles.fill} pointerEvents="box-none">
          <Attribution />
        </View>
        <View style={[styles.column, { gap: spacing.sm }]} pointerEvents="box-none">
          {wide ? null : (
            <IconButton
              icon="layers"
              variant="floating"
              accessibilityLabel={mapStrings.layers}
              accessibilityHint={mapStrings.layersHint}
              onPress={() => setLayersOpen(true)}
              testID="map-layers"
            />
          )}
          <IconButton
            icon="pin"
            variant="floating"
            accessibilityLabel={reportStrings.spot.pinButton}
            accessibilityHint={reportStrings.spot.pinHint}
            onPress={openSpotSheetFromButton}
            testID="map-spot"
          />
          <IconButton
            icon="locate"
            variant="floating"
            accessibilityLabel={mapStrings.recenter}
            accessibilityHint={mapStrings.recenterHint}
            selected={following}
            onPress={recenter}
            testID="map-recenter"
          />
        </View>
      </View>

      {goneCamera ? (
        <GoneReportSheet camera={goneCamera} onClose={() => setGoneCamera(null)} />
      ) : spotAt ? (
        <SpotSheet report={spotAt.report} park={spotAt.park} onClose={closeSpotSheet} />
      ) : parkingOpen && parking ? (
        <ParkingSheet
          spot={parking}
          now={Date.now()}
          onRoute={routeToParking}
          onClose={() => setParkingOpen(false)}
        />
      ) : selected ? (
        <CameraDetailSheet
          camera={selected}
          onClose={() => setSelected(null)}
          onReportGone={() => {
            setGoneCamera(selected);
            setSelected(null);
          }}
        />
      ) : layersOpen ? (
        <LayersSheet onClose={() => setLayersOpen(false)} />
      ) : null}
    </View>
  );

  return (
    <AdaptiveShell
      map={map}
      panelVisible={wide}
      panel={
        <NearbyPanel
          index={index}
          position={position}
          types={types}
          units={units}
          onSelect={selectCamera}
          onSearch={openSearch}
          onLayers={() => {
            setSelected(null);
            setLayersOpen(true);
          }}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  top: { position: 'absolute' },
  bottom: { position: 'absolute', flexDirection: 'row', alignItems: 'flex-end' },
  column: { alignItems: 'flex-end' },
});
