import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../theme/useTheme';
import { IconButton } from './IconButton';

export interface SheetHeaderProps {
  title: string;
  /** Shows the close (X) button. */
  onClose?: () => void;
  /** What the close button says to screen readers ("Close", "Done"). */
  closeLabel: string;
  /** Drawn just before the title, such as a camera badge. */
  leading?: ReactNode;
  testID?: string;
}

/**
 * The top row of a bottom sheet over the map: the close button, then the title.
 *
 * The close button is on the left on purpose. A tall sheet reaches the top of the screen, where
 * some phones draw their own overlay over the top-right corner (the status circle with the time,
 * battery and Wi-Fi), which covered a close button placed there.
 */
export function SheetHeader({ title, onClose, closeLabel, leading, testID }: SheetHeaderProps) {
  const { colors, spacing, typography } = useTheme();
  return (
    <View style={[styles.header, { gap: spacing.sm }]} testID={testID}>
      {onClose ? (
        <IconButton
          icon="close"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          testID={testID ? `${testID}-close` : undefined}
        />
      ) : null}
      {leading}
      <Text
        style={[typography.heading, styles.title, { color: colors.text }]}
        accessibilityRole="header"
      >
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1 },
});
