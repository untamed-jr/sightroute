import { useState } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';

import { Button } from '../components/Button';
import { reportStrings } from '../i18n/report';
import { useParking } from '../state/parking';
import { useTheme } from '../theme/useTheme';

/**
 * On arrival: offer to remember where the car is. Saved on the phone only. `at` is where the
 * car stopped (the last GPS fix), which can be far from a destination's own point, such as a
 * mall's centre.
 */
export function ParkingOffer({ at }: { at: { lat: number; lon: number } }) {
  const { colors, spacing, typography } = useTheme();
  const [saved, setSaved] = useState(false);
  const p = reportStrings.parking;

  if (saved) {
    return (
      <Text
        accessibilityRole="text"
        accessibilityLiveRegion="polite"
        style={[typography.bodyStrong, { color: colors.accentText }]}
        testID="parking-offer-saved"
      >
        {p.offerSaved}
      </Text>
    );
  }
  return (
    <View style={{ gap: spacing.xs }} testID="parking-offer">
      <Text style={[typography.bodyStrong, { color: colors.text }]}>{p.offerTitle}</Text>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{p.offerBody}</Text>
      <Button
        label={p.offerYes}
        icon="pin"
        variant="secondary"
        onPress={() => {
          useParking.getState().save({ lat: at.lat, lon: at.lon });
          setSaved(true);
          // The live region below is Android-only; VoiceOver needs an announcement.
          AccessibilityInfo.announceForAccessibility(p.offerSaved);
        }}
        testID="parking-offer-save"
      />
    </View>
  );
}
