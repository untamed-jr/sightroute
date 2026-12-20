import * as Location from 'expo-location';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { Icon, type IconName } from '../components/Icon';
import { Screen } from '../components/Screen';
import { strings } from '../i18n';
import { useSettings } from '../state/settings';
import { useTheme } from '../theme/useTheme';
import { useLanguage } from '../i18n/language';

const CARD_ICONS: readonly IconName[] = ['camera-alpr', 'drive', 'check'];
const LOCATION_ICON: IconName = 'locate';

type LocationPhase = 'ask' | 'requesting' | 'denied';

/**
 * First launch: three short cards, then the location explainer and the system
 * prompt. Asks for "While Using" location only. Finishing (whatever the answer)
 * sets `onboarded`, and the root layout's guard moves on to the map.
 */
export default function Onboarding() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const { colors, spacing, typography } = useTheme();
  const finish = () => useSettings.getState().set({ onboarded: true });
  const o = strings.onboarding;
  const cards = o.cards;
  const totalSteps = cards.length + 1;

  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<LocationPhase>('ask');

  const onLocationStep = step >= cards.length;
  const card = onLocationStep ? undefined : cards[step];

  async function requestLocation() {
    setPhase('requesting');
    let granted: boolean;
    try {
      granted = (await Location.requestForegroundPermissionsAsync()).granted;
    } catch {
      granted = false;
    }
    if (granted) finish();
    else setPhase('denied');
  }

  const icon = onLocationStep ? LOCATION_ICON : (CARD_ICONS[step] ?? 'check');
  const title = card ? card.title : phase === 'denied' ? o.location.deniedTitle : o.location.title;
  const body = card ? card.body : phase === 'denied' ? o.location.deniedBody : o.location.body;

  const footer = !onLocationStep ? (
    <>
      <Button label={o.next} onPress={() => setStep(step + 1)} />
      <Button
        label={o.skip}
        accessibilityHint={o.skipHint}
        variant="ghost"
        onPress={() => setStep(cards.length)}
      />
    </>
  ) : phase === 'denied' ? (
    <Button label={o.location.done} onPress={finish} />
  ) : (
    <Button
      label={o.location.continue}
      accessibilityHint={o.location.continueHint}
      loading={phase === 'requesting'}
      onPress={requestLocation}
    />
  );

  return (
    <Screen footer={footer} testID="onboarding">
      <View style={[styles.hero, { gap: spacing.md, paddingTop: spacing.xl }]}>
        <View
          style={[styles.badge, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Icon name={icon} color={colors.accentText} size={56} strokeWidth={1.75} />
        </View>
        <Text
          accessibilityLabel={o.step(step + 1, totalSteps)}
          style={[typography.overline, { color: colors.textSecondary }]}
        >
          {o.step(step + 1, totalSteps)}
        </Text>
        <Text
          accessibilityRole="header"
          style={[typography.title, styles.center, { color: colors.text }]}
        >
          {title}
        </Text>
        <Text style={[typography.body, styles.center, { color: colors.textSecondary }]}>
          {body}
        </Text>
        {onLocationStep && phase !== 'denied' ? (
          <Text style={[typography.caption, styles.center, { color: colors.textSecondary }]}>
            {o.location.privacy}
          </Text>
        ) : null}
        <View
          style={[styles.dots, { gap: spacing.xs }]}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {Array.from({ length: totalSteps }, (_, i) => (
            <View
              key={i}
              style={[styles.dot, { backgroundColor: i === step ? colors.accent : colors.border }]}
            />
          ))}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center' },
  badge: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  center: { textAlign: 'center' },
  dots: { flexDirection: 'row' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
