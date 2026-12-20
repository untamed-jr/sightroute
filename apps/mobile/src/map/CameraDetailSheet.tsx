import { BottomSheetView } from '@gorhom/bottom-sheet';
import type { Camera } from '@sightroute/core';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Icon, cameraIconName } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { Sheet } from '../components/Sheet';
import { mapStrings } from '../i18n/map';
import { reportStrings } from '../i18n/report';
import { useTheme } from '../theme/useTheme';
import { facingText, osmEditUrl } from './cameraFeatures';

export interface CameraDetailProps {
  camera: Camera;
  onClose: () => void;
  /** Starts the "gone or wrong" note to OpenStreetMap. The button shows only when this is set. */
  onReportGone?: () => void;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What we know about one camera, and where to correct it. */
export function CameraDetail({ camera, onClose, onReportGone }: CameraDetailProps) {
  const { colors, radius, spacing, typography } = useTheme();
  const d = mapStrings.detail;
  const typeName = mapStrings.cameraType[camera.type];
  const facing = facingText(camera.directions);
  const operator = camera.operator ?? camera.brand;

  const rows: Array<{ label: string; value: string }> = [
    { label: d.facing, value: facing ? capitalize(facing) : d.facingUnknown },
  ];
  if (operator) rows.push({ label: d.operator, value: operator });
  rows.push({ label: d.source, value: d.sourceValue });

  return (
    <View style={{ gap: spacing.sm }} testID="camera-detail">
      <View style={[styles.header, { gap: spacing.sm }]}>
        <View
          style={[
            styles.typeIcon,
            { backgroundColor: colors.camera[camera.type], borderRadius: radius.pill },
          ]}
        >
          <Icon name={cameraIconName[camera.type]} color={colors.onCamera[camera.type]} size={24} />
        </View>
        <Text
          style={[typography.heading, styles.flex, { color: colors.text }]}
          accessibilityRole="header"
        >
          {typeName}
        </Text>
        <IconButton icon="close" accessibilityLabel={d.close} onPress={onClose} />
      </View>
      <View style={{ gap: spacing.xs }}>
        {rows.map((row) => (
          <View
            key={row.label}
            style={[styles.row, { gap: spacing.sm }]}
            accessible
            accessibilityLabel={`${row.label}: ${row.value}`}
          >
            <Text style={[typography.body, { color: colors.textSecondary }]}>{row.label}</Text>
            <Text style={[typography.bodyStrong, styles.value, { color: colors.text }]}>
              {row.value}
            </Text>
          </View>
        ))}
      </View>
      {onReportGone ? (
        <Button
          label={reportStrings.form.goneTitle}
          icon="info"
          variant="secondary"
          accessibilityHint={reportStrings.spot.reportHint}
          onPress={onReportGone}
          testID="camera-report-gone"
        />
      ) : null}
      <Button
        label={d.report}
        icon="external"
        variant="ghost"
        accessibilityHint={d.reportHint}
        onPress={() => Linking.openURL(osmEditUrl(camera.id)).catch(() => undefined)}
        testID="camera-report"
      />
    </View>
  );
}

/** The camera detail as a bottom sheet over the map. Mount it only while a camera is selected. */
export function CameraDetailSheet({ camera, onClose, onReportGone }: CameraDetailProps) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Sheet index={0} onClose={onClose} accessibilityLabel={mapStrings.cameraType[camera.type]}>
      <BottomSheetView
        style={{
          paddingHorizontal: spacing.md,
          paddingTop: spacing.xs,
          paddingBottom: insets.bottom + spacing.sm,
        }}
      >
        <CameraDetail camera={camera} onClose={onClose} onReportGone={onReportGone} />
      </BottomSheetView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  typeIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
  value: { flexShrink: 1, textAlign: 'right' },
});
