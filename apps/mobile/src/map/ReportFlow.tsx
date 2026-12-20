import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import type { Camera, CameraType } from '@sightroute/core';
import { useState } from 'react';
import { AccessibilityInfo, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/Button';
import { mapStrings } from '../i18n/map';
import { reportStrings as t } from '../i18n/report';
import {
  createOsmNote,
  MAX_COMMENT_LENGTH,
  OsmNoteError,
  type CreatedNote,
  type FacingChoice,
  type NoteReport,
} from '../report/osmNote';
import { rateLimitStatus } from '../report/rateLimit';
import { useReports } from '../state/reports';
import { useTheme } from '../theme/useTheme';

export type ReportSeed =
  { kind: 'missing'; lat: number; lon: number } | { kind: 'gone'; camera: Camera };

export interface ReportFlowProps {
  seed: ReportSeed;
  onClose: () => void;
  /** For tests. */
  send?: (report: NoteReport) => Promise<CreatedNote>;
  now?: () => number;
}

const TYPES: CameraType[] = ['alpr', 'speed', 'red_light'];
const FACINGS: FacingChoice[] = ['north', 'east', 'south', 'west', 'unsure'];

type Phase =
  | { name: 'form' }
  | { name: 'sending' }
  | { name: 'done'; note: CreatedNote }
  | { name: 'error'; message: string };

function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; text: string; spoken: string }>;
  value: T | undefined;
  onChange: (value: T) => void;
  testID: string;
}) {
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  return (
    <View
      style={{ gap: spacing.xs }}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      testID={testID}
    >
      <Text style={[typography.bodyStrong, { color: colors.text }]}>{label}</Text>
      <View style={[styles.wrap, { gap: spacing.xs }]}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              accessibilityRole="radio"
              accessibilityLabel={o.spoken}
              accessibilityState={{ checked: selected }}
              testID={`${testID}-${o.value}`}
              style={{
                minHeight: Math.max(minTouchTarget, 48),
                minWidth: Math.max(minTouchTarget, 48),
                paddingHorizontal: spacing.sm,
                borderRadius: radius.md,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: selected ? 'transparent' : colors.border,
                backgroundColor: selected ? colors.accent : colors.surfaceRaised,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={[typography.label, { color: selected ? colors.onAccent : colors.text }]}>
                {o.text}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Reporting a camera to OpenStreetMap: a one-time explainer, a short form, then an anonymous
 * note. Nothing about the report is stored here except the send time for the hourly limit.
 */
export function ReportFlow({
  seed,
  onClose,
  send = createOsmNote,
  now = Date.now,
}: ReportFlowProps) {
  const { colors, spacing, typography } = useTheme();
  const explainerSeen = useReports((s) => s.explainerSeen);
  const [explained, setExplained] = useState(explainerSeen);
  const [type, setType] = useState<CameraType>('alpr');
  const [facing, setFacing] = useState<FacingChoice | undefined>(undefined);
  const [comment, setComment] = useState('');
  const [phase, setPhase] = useState<Phase>({ name: 'form' });

  const gone = seed.kind === 'gone';

  if (!explained) {
    return (
      <View style={{ gap: spacing.sm }} testID="report-explainer">
        <Text style={[typography.heading, { color: colors.text }]} accessibilityRole="header">
          {t.explainer.title}
        </Text>
        <Text style={[typography.body, { color: colors.text }]}>{t.explainer.body}</Text>
        <Text style={[typography.body, { color: colors.textSecondary }]}>{t.explainer.ip}</Text>
        <Button
          label={t.explainer.continue}
          onPress={() => {
            useReports.getState().markExplainerSeen();
            setExplained(true);
          }}
          testID="report-explainer-continue"
        />
        <Button label={t.explainer.cancel} variant="ghost" onPress={onClose} />
      </View>
    );
  }

  if (phase.name === 'done') {
    const { note } = phase;
    return (
      <View style={{ gap: spacing.sm }} testID="report-done">
        <Text style={[typography.heading, { color: colors.text }]} accessibilityRole="header">
          {t.done.title}
        </Text>
        <Text style={[typography.body, { color: colors.text }]}>{t.done.body}</Text>
        <Button
          label={t.done.link}
          icon="external"
          variant="secondary"
          accessibilityHint={t.done.linkHint}
          onPress={() => Linking.openURL(note.url).catch(() => undefined)}
          testID="report-note-link"
        />
        <Button label={t.done.close} onPress={onClose} testID="report-close" />
      </View>
    );
  }

  // The "alert" role alone is not announced on iOS, so announce the error too.
  const fail = (message: string) => {
    setPhase({ name: 'error', message });
    AccessibilityInfo.announceForAccessibility(`${t.errors.title}. ${message}`);
  };

  const submit = async () => {
    const current = now();
    const status = rateLimitStatus(useReports.getState().sentAt, current);
    if (!status.allowed) {
      const minutes = Math.max(1, Math.ceil(((status.retryAt ?? current) - current) / 60_000));
      fail(t.errors.limit(minutes));
      return;
    }
    const report: NoteReport =
      seed.kind === 'missing'
        ? { kind: 'missing', type, lat: seed.lat, lon: seed.lon, facing, comment }
        : { kind: 'gone', camera: seed.camera, comment };
    setPhase({ name: 'sending' });
    try {
      const note = await send(report);
      useReports.getState().recordSend(now());
      setPhase({ name: 'done', note });
      // The form is replaced, so say what happened.
      AccessibilityInfo.announceForAccessibility(`${t.done.title}. ${t.done.body}`);
    } catch (error) {
      const kind = error instanceof OsmNoteError ? error.kind : 'network';
      fail(t.errors[kind]);
    }
  };

  const sending = phase.name === 'sending';
  return (
    <View style={{ gap: spacing.sm }} testID="report-form">
      <Text style={[typography.heading, { color: colors.text }]} accessibilityRole="header">
        {gone ? t.form.goneTitle : t.form.missingTitle}
      </Text>
      {seed.kind === 'gone' ? (
        <Text style={[typography.body, { color: colors.textSecondary }]}>
          {t.form.goneIntro(mapStrings.cameraType[seed.camera.type])}
        </Text>
      ) : (
        <>
          <Chips
            label={t.form.type}
            testID="report-type"
            options={TYPES.map((v) => ({
              value: v,
              text: t.types[v],
              spoken: mapStrings.cameraType[v],
            }))}
            value={type}
            onChange={setType}
          />
          <Chips
            label={t.form.facing}
            testID="report-facing"
            options={FACINGS.map((v) => ({
              value: v,
              text: t.facing[v],
              spoken: t.facingLabel[v],
            }))}
            value={facing}
            onChange={setFacing}
          />
        </>
      )}
      <View style={{ gap: spacing.xs }}>
        <Text style={[typography.bodyStrong, { color: colors.text }]}>{t.form.comment}</Text>
        <BottomSheetTextInput
          value={comment}
          onChangeText={setComment}
          maxLength={MAX_COMMENT_LENGTH}
          placeholder={t.form.commentPlaceholder}
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel={t.form.comment}
          accessibilityHint={t.form.commentHint}
          multiline
          testID="report-comment"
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
      </View>
      {phase.name === 'error' ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLabel={`${t.errors.title}. ${phase.message}`}
          testID="report-error"
          style={{ gap: spacing.xxs }}
        >
          <Text style={[typography.bodyStrong, { color: colors.alertText }]}>{t.errors.title}</Text>
          <Text style={[typography.body, { color: colors.text }]}>{phase.message}</Text>
        </View>
      ) : null}
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{t.form.notice}</Text>
      <Button
        label={sending ? t.form.sending : phase.name === 'error' ? t.errors.retry : t.form.send}
        loading={sending}
        accessibilityHint={t.form.sendHint}
        onPress={() => void submit()}
        testID="report-send"
      />
      <Button label={t.form.cancel} variant="ghost" onPress={onClose} testID="report-cancel" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
