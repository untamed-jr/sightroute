import { BottomSheetScrollView, BottomSheetTextInput, BottomSheetView } from '@gorhom/bottom-sheet';
import type { Camera } from '@sightroute/core';
import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';
import { reportStrings as t, timeAgo } from '../i18n/report';
import { MAX_PARKING_NOTE, useParking, type ParkingSpot } from '../state/parking';
import { useTheme } from '../theme/useTheme';
import { ReportFlow, type ReportSeed } from './ReportFlow';

function Body({ children, label }: { children: React.ReactNode; label: string }) {
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Sheet index={0} snapPoints={['70%']} enableDynamicSizing={false} accessibilityLabel={label}>
      <BottomSheetScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: spacing.md,
          paddingTop: spacing.xs,
          paddingBottom: insets.bottom + spacing.md,
        }}
      >
        {children}
      </BottomSheetScrollView>
    </Sheet>
  );
}

/** Reports a camera that is gone or wrong. Mount while open. */
export function GoneReportSheet({ camera, onClose }: { camera: Camera; onClose: () => void }) {
  return (
    <Body label={t.form.goneTitle}>
      <ReportFlow seed={{ kind: 'gone', camera }} onClose={onClose} />
    </Body>
  );
}

type SpotStep = 'menu' | 'park' | 'report';

/**
 * Options for a point on the map: report a camera at `report`, or save `park` as where you
 * parked. They are the same point after a long press.
 */
export function SpotSheet({
  report,
  park,
  onClose,
}: {
  report: { lat: number; lon: number };
  park: { lat: number; lon: number };
  onClose: () => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const [step, setStep] = useState<SpotStep>('menu');
  const [note, setNote] = useState('');
  const seed: ReportSeed = { kind: 'missing', lat: report.lat, lon: report.lon };
  const samePoint = report.lat === park.lat && report.lon === park.lon;

  return (
    <Body label={t.spot.title}>
      {step === 'report' ? (
        <ReportFlow seed={seed} onClose={onClose} />
      ) : step === 'park' ? (
        <View style={{ gap: spacing.sm }} testID="parking-form">
          <Text style={[typography.heading, { color: colors.text }]} accessibilityRole="header">
            {t.parking.saveTitle}
          </Text>
          <Text style={[typography.bodyStrong, { color: colors.text }]}>{t.parking.noteLabel}</Text>
          <BottomSheetTextInput
            value={note}
            onChangeText={setNote}
            maxLength={MAX_PARKING_NOTE}
            placeholder={t.parking.notePlaceholder}
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={t.parking.noteLabel}
            testID="parking-note"
            style={[
              typography.body,
              {
                color: colors.text,
                backgroundColor: colors.surfaceRaised,
                borderColor: colors.border,
                borderWidth: StyleSheet.hairlineWidth,
                borderRadius: 12,
                padding: spacing.sm,
                minHeight: 52,
              },
            ]}
          />
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            {t.parking.saveHint}
          </Text>
          <Button
            label={t.parking.save}
            accessibilityHint={t.parking.saveHint}
            onPress={() => {
              useParking.getState().save({ lat: park.lat, lon: park.lon, note });
              // The sheet closes, so say it worked.
              AccessibilityInfo.announceForAccessibility(t.parking.saved);
              onClose();
            }}
            testID="parking-save"
          />
          <Button label={t.spot.close} variant="ghost" onPress={onClose} />
        </View>
      ) : (
        <BottomSheetView style={{ gap: spacing.sm }} testID="spot-menu">
          <Text style={[typography.heading, { color: colors.text }]} accessibilityRole="header">
            {t.spot.title}
          </Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            {samePoint ? t.spot.wherePin : t.spot.whereSplit}
          </Text>
          <Button
            label={t.spot.report}
            icon="camera-alpr"
            accessibilityHint={t.spot.reportHint}
            onPress={() => setStep('report')}
            testID="spot-report"
          />
          <Button
            label={t.spot.parked}
            icon="pin"
            variant="secondary"
            accessibilityHint={t.spot.parkedHint}
            onPress={() => setStep('park')}
            testID="spot-parked"
          />
          <Button label={t.spot.close} variant="ghost" onPress={onClose} testID="spot-close" />
        </BottomSheetView>
      )}
    </Body>
  );
}

/** Tapped "P" marker: route to the car or clear the spot. */
export function ParkingSheet({
  spot,
  now,
  onRoute,
  onClose,
}: {
  spot: ParkingSpot;
  now: number;
  onRoute: () => void;
  onClose: () => void;
}) {
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Sheet index={0} onClose={onClose} accessibilityLabel={t.parking.sheetTitle}>
      <BottomSheetView
        style={{
          paddingHorizontal: spacing.md,
          paddingTop: spacing.xs,
          paddingBottom: insets.bottom + spacing.sm,
          gap: spacing.sm,
        }}
        testID="parking-sheet"
      >
        <Text style={[typography.heading, { color: colors.text }]} accessibilityRole="header">
          {t.parking.sheetTitle}
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary }]}>
          {spot.note ? `${spot.note}. ` : ''}
          {t.parking.savedAgo(timeAgo(spot.savedAt, now))}
        </Text>
        <Button
          label={t.parking.route}
          icon="drive"
          accessibilityHint={t.parking.routeHint}
          onPress={onRoute}
          testID="parking-route"
        />
        <Button
          label={t.parking.clear}
          variant="danger"
          accessibilityHint={t.parking.clearHint}
          onPress={() => {
            useParking.getState().clear();
            onClose();
          }}
          testID="parking-clear"
        />
        {/* A way out without dragging the sheet, which a screen reader can't do. */}
        <Button label={t.parking.close} variant="ghost" onPress={onClose} testID="parking-close" />
      </BottomSheetView>
    </Sheet>
  );
}
