import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Card } from '../components/Card';
import { Icon } from '../components/Icon';
import { ListRow } from '../components/ListRow';
import { Screen } from '../components/Screen';
import { strings } from '../i18n';
import { useTheme } from '../theme/useTheme';
import { useLanguage } from '../i18n/language';

/** External pages. Shown by label only; never display these URLs in the UI. */
const ABOUT_LINKS = {
  privacyPolicy: 'https://untamed-jr.github.io/sightroute/privacy.html',
  sourceCode: 'https://github.com/untamed-jr/sightroute',
  website: 'https://untamed-jr.github.io/sightroute/',
  osmCopyright: 'https://www.openstreetmap.org/copyright',
  geoapify: 'https://www.geoapify.com/',
  // The link-back LocationIQ's free plan asks for: "Search by LocationIQ.com", to this address.
  locationiq: 'https://locationiq.com',
  openrouteservice: 'https://openrouteservice.org/',
  overture: 'https://overturemaps.org/',
  tomtom: 'https://www.tomtom.com/',
} as const;

function open(url: string) {
  Linking.openURL(url).catch(() => undefined);
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function AboutScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const { colors, spacing, typography } = useTheme();
  const a = strings.about;
  const version = Constants.expoConfig?.version ?? '0.0.0';

  return (
    <Screen title={a.title} onBack={goBack} testID="about">
      <View style={[styles.hero, { gap: spacing.xs, paddingVertical: spacing.sm }]}>
        <Icon name="locate" color={colors.accentText} size={48} strokeWidth={1.75} />
        <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
          {strings.appName}
        </Text>
        <Text style={[typography.caption, { color: colors.textSecondary }]}>
          {a.version(version)}
        </Text>
        <Text style={[typography.bodyStrong, styles.center, { color: colors.text }]}>
          {a.tagline}
        </Text>
        <Text style={[typography.body, styles.center, { color: colors.textSecondary }]}>
          {a.noCatch}
        </Text>
      </View>

      <Card title={a.sections.data}>
        <View style={{ gap: spacing.xs }}>
          <Text style={[typography.bodyStrong, { color: colors.text }]}>{a.osmAttribution}</Text>
          <Text style={[typography.body, { color: colors.textSecondary }]}>{a.osmBody}</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>{a.tiles}</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>{a.routing}</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>{a.backups}</Text>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>{a.businesses}</Text>
        </View>
      </Card>

      <Card title={a.sections.openSource}>
        <Text style={[typography.body, { color: colors.text }]}>{a.license}</Text>
      </Card>

      <Card title={a.sections.links} flush>
        <ListRow
          title={a.privacyPolicy}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.privacyPolicy)}
        />
        <ListRow
          title={a.sourceCode}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.sourceCode)}
          divider
        />
        <ListRow
          title={a.osmCopyright}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.osmCopyright)}
          divider
        />
        <ListRow
          title={a.geoapify}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.geoapify)}
          divider
        />
        <ListRow
          title={a.locationiq}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.locationiq)}
          divider
        />
        <ListRow
          title={a.openrouteservice}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.openrouteservice)}
          divider
        />
        <ListRow
          title={a.overture}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.overture)}
          divider
        />
        <ListRow
          title={a.tomtom}
          kind="link"
          accessibilityHint={strings.common.opensInBrowser}
          onPress={() => open(ABOUT_LINKS.tomtom)}
          divider
        />
        <ListRow
          title={a.website}
          kind="link"
          accessibilityHint={a.websiteHint}
          onPress={() => open(ABOUT_LINKS.website)}
          divider
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center' },
  center: { textAlign: 'center' },
});
