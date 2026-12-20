import { BottomSheetView } from '@gorhom/bottom-sheet';
import { CAMERA_TYPES, type CameraType } from '@sightroute/core';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cameraIconName } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { Segmented } from '../components/Segmented';
import { Sheet } from '../components/Sheet';
import { Toggle } from '../components/Toggle';
import { strings } from '../i18n';
import { mapStrings } from '../i18n/map';
import { useSettings, type ThemePreference } from '../state/settings';
import { useTheme } from '../theme/useTheme';

const THEME_OPTIONS: readonly ThemePreference[] = ['system', 'light', 'dark'];

/**
 * Camera-type toggles and the map theme.
 *
 * The toggles are bound to `settings.mapCameraTypes`: they decide which cameras the maps show
 * and the nearby list counts, never which ones alert (that is `alertTypes`, set in Settings).
 * The sheet says so under the toggles.
 */
export function LayersPanel({ onClose }: { onClose?: () => void }) {
  const { colors, spacing, typography } = useTheme();
  const mapCameraTypes = useSettings((s) => s.mapCameraTypes);
  const heatmap = useSettings((s) => s.mapHeatmap);
  const theme = useSettings((s) => s.theme);
  const set = useSettings((s) => s.set);
  const l = mapStrings.layersSheet;

  const toggleType = (type: CameraType, on: boolean) =>
    set({
      mapCameraTypes: on
        ? CAMERA_TYPES.filter((t) => t === type || mapCameraTypes.includes(t))
        : mapCameraTypes.filter((t) => t !== type),
    });

  return (
    <View style={{ gap: spacing.xs }} testID="layers-panel">
      <View style={styles.header}>
        <Text
          style={[typography.heading, styles.flex, { color: colors.text }]}
          accessibilityRole="header"
        >
          {l.title}
        </Text>
        {onClose ? <IconButton icon="close" accessibilityLabel={l.done} onPress={onClose} /> : null}
      </View>
      <Text style={[typography.overline, { color: colors.textSecondary }]}>
        {l.cameras.toUpperCase()}
      </Text>
      {CAMERA_TYPES.map((type, i) => (
        <Toggle
          key={type}
          label={strings.cameraTypes[type]}
          icon={cameraIconName[type]}
          iconColor={colors.camera[type]}
          value={mapCameraTypes.includes(type)}
          onValueChange={(on) => toggleType(type, on)}
          divider={i > 0}
        />
      ))}
      <Toggle
        label={l.heatmap}
        description={l.heatmapHint}
        value={heatmap}
        onValueChange={(on) => set({ mapHeatmap: on })}
        divider
        testID="layers-heatmap"
      />
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{l.camerasNote}</Text>
      <Segmented
        label={l.theme}
        options={THEME_OPTIONS.map((value) => ({
          value,
          label: strings.settings.themeOptions[value],
        }))}
        value={theme}
        onChange={(value) => set({ theme: value })}
      />
    </View>
  );
}

/** The layers panel as a bottom sheet over the map. Mount it only while open. */
export function LayersSheet({ onClose }: { onClose: () => void }) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Sheet index={0} onClose={onClose}>
      <BottomSheetView
        style={{
          paddingHorizontal: spacing.sm,
          paddingTop: spacing.xs,
          paddingBottom: insets.bottom + spacing.sm,
        }}
      >
        <LayersPanel onClose={onClose} />
      </BottomSheetView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
});
