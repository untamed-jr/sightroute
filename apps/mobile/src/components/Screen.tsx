import { useRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { strings } from '../i18n';
import { useTheme } from '../theme/useTheme';
import { IconButton } from './IconButton';

export interface ScreenProps {
  children: ReactNode;
  /** Large title, announced as the screen header. */
  title?: string;
  /** Shows a back button that calls this. */
  onBack?: () => void;
  /** Wrap content in a ScrollView (default true) so large text never clips. */
  scroll?: boolean;
  /** Content pinned below the scroll area, e.g. a primary button. */
  footer?: ReactNode;
  edges?: readonly Edge[];
  testID?: string;
  /** Opens scrolled to the end (the App Store screenshot of Settings' data section). */
  startAtEnd?: boolean;
}

/** Standard full-screen page: safe areas, theme background, optional header and footer. */
export function Screen({
  children,
  title,
  onBack,
  scroll = true,
  footer,
  edges = ['top', 'bottom', 'left', 'right'],
  testID,
  startAtEnd = false,
}: ScreenProps) {
  const scrolled = useRef<ScrollViewInstance>(null);
  const atEnd = useRef(!startAtEnd);
  const { colors, spacing, typography } = useTheme();
  const padding = { paddingHorizontal: spacing.sm, paddingBottom: spacing.md, gap: spacing.md };

  return (
    <SafeAreaView
      edges={edges}
      style={[styles.fill, { backgroundColor: colors.background }]}
      testID={testID}
    >
      {onBack || title ? (
        <View style={[styles.header, { paddingHorizontal: spacing.xs, gap: spacing.xxs }]}>
          {onBack ? (
            <IconButton
              icon="chevron-left"
              accessibilityLabel={strings.common.back}
              onPress={onBack}
            />
          ) : null}
          {title ? (
            <Text
              accessibilityRole="header"
              style={[
                typography.title,
                styles.title,
                { color: colors.text, paddingHorizontal: onBack ? 0 : spacing.xs },
              ]}
            >
              {title}
            </Text>
          ) : null}
        </View>
      ) : null}
      {scroll ? (
        <ScrollView
          ref={scrolled}
          onContentSizeChange={() => {
            if (atEnd.current) return;
            atEnd.current = true;
            scrolled.current?.scrollToEnd({ animated: false });
          }}
          style={styles.fill}
          contentContainerStyle={[padding, { paddingTop: spacing.xs }]}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, padding]}>{children}</View>
      )}
      {footer ? (
        <View style={{ paddingHorizontal: spacing.sm, paddingBottom: spacing.sm, gap: spacing.xs }}>
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  title: { flex: 1 },
});
