import { CAMERA_TYPES, type CameraType, type Units } from '@sightroute/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Text } from 'react-native';
import { LiveActivityModule } from '../../modules/live-activity';
import {
  lockScreenAlertsSupported,
  requestLockScreenAlertPermission,
} from '../alerts/lockScreenAlerts';
import { CameraDataStatusRow } from '../components/CameraDataStatusRow';
import { Card } from '../components/Card';
import { DrivingSettings } from '../components/DrivingSettings';
import { cameraIconName } from '../components/Icon';
import { ListRow } from '../components/ListRow';
import { Screen } from '../components/Screen';
import { Segmented } from '../components/Segmented';
import { useLanguage, type LanguagePreference } from '../i18n/language';
import { TestVoiceRow } from '../components/TestVoiceRow';
import { Toggle } from '../components/Toggle';
import { strings } from '../i18n';
import { accessibilityStrings } from '../i18n/accessibility';
import { liveActivityStrings } from '../i18n/liveActivity';
import { notificationStrings } from '../i18n/notifications';
import { mapStrings } from '../i18n/map';
import { isLiveActivitySupported } from '../liveActivity/session';
import { SCREENSHOT_MODE } from '../screenshot/mode';
import { takeScreenshotRequest } from '../screenshot/requests';
import { useCameraDataStatus } from '../state/cameraData';
import { usePlaces } from '../state/places';
import {
  ALERT_DISTANCE_OPTIONS,
  DEFAULT_SETTINGS,
  useSettings,
  type SettingsData,
  type ThemePreference,
} from '../state/settings';
import { useTheme } from '../theme/useTheme';

const UNIT_OPTIONS: readonly Units[] = ['imperial', 'metric'];
const THEME_OPTIONS: readonly ThemePreference[] = ['system', 'light', 'dark'];
const LANGUAGE_OPTIONS: readonly LanguagePreference[] = ['system', 'en', 'es'];

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function SettingsScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const { colors, typography } = useTheme();
  // App Store screenshots only (src/screenshot): the privacy shot opens on "Your data".
  const [atEnd] = useState(() => SCREENSHOT_MODE && takeScreenshotRequest('settingsAtEnd'));
  const s = strings.settings;
  const a = accessibilityStrings.settings;
  const settings = useSettings();
  const set = (partial: Partial<SettingsData>) => settings.set(partial);
  const cameraData = useCameraDataStatus();
  // Only builds with the Live Activity extension (iOS) offer the switch.
  const liveActivitySupported = isLiveActivitySupported(LiveActivityModule);

  const toggleType = (type: CameraType, on: boolean) => {
    const next = on
      ? CAMERA_TYPES.filter((t) => t === type || settings.alertTypes.includes(t))
      : settings.alertTypes.filter((t) => t !== type);
    set({ alertTypes: next });
  };

  // Permission is asked for only here, when the driver turns this on. If it's refused the switch
  // stays off and says where to allow it.
  const onLockScreenAlerts = async (on: boolean) => {
    if (!on) {
      set({ alertNotifications: false });
      return;
    }
    if (await requestLockScreenAlertPermission()) {
      useSettings.getState().set({ alertNotifications: true });
      return;
    }
    Alert.alert(notificationStrings.deniedTitle, notificationStrings.deniedBody, [
      { text: strings.common.cancel, style: 'cancel' },
      { text: notificationStrings.openSettings, onPress: () => void Linking.openSettings() },
    ]);
  };

  const confirmClearPlaces = () =>
    Alert.alert(s.clearPlacesConfirmTitle, s.clearPlacesConfirmBody, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: s.clearPlacesConfirm,
        style: 'destructive',
        onPress: () => usePlaces.getState().clearAll(),
      },
    ]);

  const confirmReset = () =>
    Alert.alert(s.resetSettingsConfirmTitle, s.resetSettingsConfirmBody, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: s.resetSettingsConfirm,
        style: 'destructive',
        // One write, so the onboarding guard never sees `onboarded: false`.
        onPress: () =>
          useSettings.getState().set({
            ...DEFAULT_SETTINGS,
            alertTypes: [...DEFAULT_SETTINGS.alertTypes],
            mapCameraTypes: [...DEFAULT_SETTINGS.mapCameraTypes],
            onboarded: true,
          }),
      },
    ]);

  const distanceLabels = s.alertDistanceOptions[settings.units];

  return (
    <Screen title={s.title} onBack={goBack} testID="settings" startAtEnd={atEnd}>
      <Card title={s.sections.alerts} flush>
        <Toggle
          label={s.autoDriveAlerts}
          description={s.autoDriveAlertsHint}
          icon="drive"
          value={settings.autoDriveAlerts}
          onValueChange={(v) => set({ autoDriveAlerts: v })}
          testID="setting-auto-drive"
        />
        <Toggle
          label={s.alertSound}
          description={s.alertSoundHint}
          icon="volume"
          value={settings.alertSound}
          onValueChange={(v) => set({ alertSound: v })}
          divider
        />
        <Toggle
          label={s.alertVoice}
          description={s.alertVoiceHint}
          value={settings.alertVoice}
          onValueChange={(v) => set({ alertVoice: v })}
          divider
        />
        <TestVoiceRow />
        <Toggle
          label={s.alertHaptics}
          value={settings.alertHaptics}
          onValueChange={(v) => set({ alertHaptics: v })}
          divider
        />
        <Segmented
          label={s.alertDistance}
          description={s.alertDistanceHint}
          options={ALERT_DISTANCE_OPTIONS.map((m) => ({ value: m, label: distanceLabels[m] }))}
          value={settings.alertDistanceMeters}
          onChange={(v) => set({ alertDistanceMeters: v })}
          divider
        />
        {lockScreenAlertsSupported() ? (
          <Toggle
            label={notificationStrings.setting}
            description={notificationStrings.settingHint}
            value={settings.alertNotifications}
            onValueChange={(v) => void onLockScreenAlerts(v)}
            divider
            testID="setting-alert-notifications"
          />
        ) : null}
      </Card>

      <Card title={s.sections.cameraTypes} flush>
        {CAMERA_TYPES.map((type, i) => (
          <Toggle
            key={type}
            label={strings.cameraTypes[type]}
            icon={cameraIconName[type]}
            iconColor={colors.camera[type]}
            value={settings.alertTypes.includes(type)}
            onValueChange={(v) => toggleType(type, v)}
            divider={i > 0}
          />
        ))}
      </Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>
        {mapStrings.settingsAlertTypesNote}
      </Text>

      <Card title={s.sections.privacyRoute} flush>
        <Toggle
          label={s.privacyRouteDefault}
          description={s.privacyRouteDefaultHint}
          value={settings.privacyRouteDefault}
          onValueChange={(v) => set({ privacyRouteDefault: v })}
        />
        <Toggle
          label={s.avoidEnforcement}
          description={s.avoidEnforcementHint}
          value={settings.avoidEnforcementCameras}
          onValueChange={(v) => set({ avoidEnforcementCameras: v })}
          divider
        />
      </Card>

      <DrivingSettings />
      <Card title={s.sections.routeOptions} flush>
        <Toggle
          label={s.avoidTolls}
          value={settings.avoidTolls}
          onValueChange={(v) => set({ avoidTolls: v })}
          testID="settings-avoid-tolls"
        />
        <Toggle
          label={s.avoidHighways}
          value={settings.avoidHighways}
          onValueChange={(v) => set({ avoidHighways: v })}
          divider
          testID="settings-avoid-highways"
        />
        <Toggle
          label={s.avoidFerries}
          value={settings.avoidFerries}
          onValueChange={(v) => set({ avoidFerries: v })}
          divider
          testID="settings-avoid-ferries"
        />
      </Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>
        {s.routeOptionsNote}
      </Text>

      <Card title={s.sections.display} flush>
        <Segmented
          label={s.units}
          options={UNIT_OPTIONS.map((u) => ({ value: u, label: s.unitOptions[u] }))}
          value={settings.units}
          onChange={(v) => set({ units: v })}
        />
        <Segmented
          label={s.theme}
          options={THEME_OPTIONS.map((t) => ({ value: t, label: s.themeOptions[t] }))}
          value={settings.theme}
          onChange={(v) => set({ theme: v })}
          divider
        />
        <Segmented
          label={s.language}
          description={s.languageHint}
          options={LANGUAGE_OPTIONS.map((l) => ({ value: l, label: s.languageOptions[l] }))}
          value={settings.language}
          onChange={(v) => set({ language: v })}
          divider
          testID="settings-language"
        />
        <Toggle
          label={s.keepAwake}
          value={settings.keepAwake}
          onValueChange={(v) => set({ keepAwake: v })}
          divider
        />
        {liveActivitySupported ? (
          <Toggle
            label={liveActivityStrings.setting}
            description={liveActivityStrings.settingHint}
            value={settings.liveActivity}
            onValueChange={(v) => set({ liveActivity: v })}
            divider
            testID="setting-live-activity"
          />
        ) : null}
      </Card>

      <Card title={a.section} flush>
        <Toggle
          label={a.largeGuidance}
          description={a.largeGuidanceHint}
          value={settings.largeGuidance}
          onValueChange={(v) => set({ largeGuidance: v })}
          testID="setting-large-guidance"
        />
        <Toggle
          label={a.shapedPins}
          description={a.shapedPinsHint}
          value={settings.shapedCameraPins}
          onValueChange={(v) => set({ shapedCameraPins: v })}
          divider
          testID="setting-shaped-pins"
        />
      </Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{a.note}</Text>

      <Card title={s.sections.cameraData} flush>
        <CameraDataStatusRow {...cameraData} />
      </Card>

      <Card title={s.sections.yourData} flush>
        <ListRow
          title={s.clearPlaces}
          accessibilityHint={s.clearPlacesHint}
          onPress={confirmClearPlaces}
          kind="action"
          destructive
        />
        <ListRow
          title={s.resetSettings}
          accessibilityHint={s.resetSettingsHint}
          onPress={confirmReset}
          kind="action"
          destructive
          divider
        />
      </Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{s.dataStaysHere}</Text>

      <Card title={s.sections.about} flush>
        <ListRow title={s.about} icon="info" onPress={() => router.push('/about')} />
      </Card>
    </Screen>
  );
}
