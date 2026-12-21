import {
  formatDistance,
  haversineMeters,
  PLACE_CATEGORIES,
  type LatLng,
  type Place,
  type PlaceCategory,
} from '@sightroute/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Icon } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { strings } from '../i18n';
import { routingStrings } from '../i18n/routing';
import { AdaptiveShell } from '../layout/AdaptiveShell';
import { computeShellLayout } from '../layout/shellLayout';
import { useLayoutMode } from '../layout/useLayoutMode';
import { getSearchBias, requestForegroundLocation } from '../routing/location';
import { SCREENSHOT_MODE } from '../screenshot/mode';
import { takeScreenshotRequest } from '../screenshot/requests';
import { useCategoryPlaces } from '../routing/useCategoryPlaces';
import { BusinessCredits, PoweredByGeoapify } from '../map/overlays';
import { hasOverture, hasTomtom } from '../routing/businessSearch';
import { SearchMap } from '../routing/SearchMap';
import { PlaceRow } from '../components/PlaceRow';
import { MIN_QUERY_LENGTH, usePlaceSearch } from '../routing/usePlaceSearch';
import { usePlaces } from '../state/places';
import { useSettings } from '../state/settings';
import { useTrip } from '../state/trip';
import { useTheme } from '../theme/useTheme';
import { useLanguage } from '../i18n/language';

const t = routingStrings.search;

/** "mexican_restaurant" → "Mexican restaurant": business search categories are data keys. */
function categoryName(category: string | undefined): string | undefined {
  if (!category) return undefined;
  const words = category.replace(/[_.]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : undefined;
}

/** Widest the list gets on large screens, so rows stay easy to scan. */
const MAX_CONTENT_WIDTH = 640;

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * Opens the route preview for a place. When adding a stop (`asStop`), adds it to the trip being
 * planned instead and goes back to that preview. A stop is never saved to recent searches: it
 * lives with the trip and goes with it (docs/privacy-data-flows.md).
 */
function choose(place: Place, remember: boolean, asStop = false) {
  if (remember && !asStop) usePlaces.getState().addRecent(place);
  if (asStop) {
    if (useTrip.getState().addStop(place)) goBack();
    else Alert.alert(t.stopNotAddedTitle, t.stopNotAddedBody);
    return;
  }
  useTrip.getState().setDestination(place);
  router.push('/route');
}

/** Long-press on a result or recent: save it as Home or Work. */
function offerSave(place: Place) {
  const { setHome, setWork } = usePlaces.getState();
  Alert.alert(t.saveTitle(place.name), place.label, [
    { text: t.setAsHome, onPress: () => setHome(place) },
    { text: t.setAsWork, onPress: () => setWork(place) },
    { text: strings.common.cancel, style: 'cancel' },
  ]);
}

/** Long-press on a saved Home or Work: remove it. */
function offerRemove(which: 'home' | 'work') {
  const { setHome, setWork } = usePlaces.getState();
  const name = which === 'home' ? t.home : t.work;
  Alert.alert(t.removeTitle(name), undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    {
      text: t.remove,
      style: 'destructive',
      onPress: () => (which === 'home' ? setHome(undefined) : setWork(undefined)),
    },
  ]);
}

/**
 * Search: Home, Work and recent searches until the user types, then debounced autocomplete
 * through the relay, biased to roughly where the phone is (rounded to about 1 km).
 *
 * Opened with `?stop=1` from the route preview's Add stop, a chosen place becomes a stop on the
 * trip being planned instead of a new destination.
 *
 * Full-screen on phones. On wide, unfolded and tabletop screens it sits in the adaptive panel
 * beside (or below) a map of the area being searched, like route preview and navigation.
 */
export default function SearchScreen() {
  // Re-renders on a new language: the navigator memoizes screens (see _layout.tsx).
  useLanguage();
  const { colors, radius, spacing, typography, minTouchTarget } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const arrangement = computeShellLayout(useLayoutMode(), window, true).arrangement;
  const overlay = arrangement === 'overlay';
  // App Store screenshots only (src/screenshot): the search shot types its query, with the
  // keyboard down so the results show.
  const [seeded] = useState(() => (SCREENSHOT_MODE ? takeScreenshotRequest('query') : null));
  const [text, setText] = useState(seeded ?? '');
  const [near, setNear] = useState<LatLng | undefined>();
  const input = useRef<TextInputInstance>(null);
  const asStop = useLocalSearchParams<{ stop?: string }>().stop === '1';

  const recents = usePlaces((s) => s.recents);
  const home = usePlaces((s) => s.home);
  const work = usePlaces((s) => s.work);

  useEffect(() => {
    let active = true;
    getSearchBias().then((p) => {
      if (active) setNear(p);
    });
    return () => {
      active = false;
    };
  }, []);

  const { results, status, retry, submit } = usePlaceSearch(text, { near });
  const searching = text.trim().length >= MIN_QUERY_LENGTH;
  const units = useSettings((s) => s.units);
  const [category, setCategory] = useState<PlaceCategory | null>(null);
  const nearby = useCategoryPlaces(searching ? null : category);

  const chips = (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={t.categoriesLabel}
      style={[styles.chips, { gap: spacing.xs }]}
      testID="search-categories"
    >
      {PLACE_CATEGORIES.map((key) => {
        const selected = category === key;
        return (
          <Pressable
            key={key}
            onPress={() => setCategory(selected ? null : key)}
            accessibilityRole="button"
            accessibilityLabel={t.categories[key]}
            accessibilityHint={t.categoryHint}
            accessibilityState={{ selected }}
            testID={`search-category-${key}`}
            style={({ pressed }) => [
              styles.chip,
              {
                minHeight: minTouchTarget,
                paddingHorizontal: spacing.sm,
                borderRadius: radius.pill,
                borderColor: selected ? colors.accentStrong : colors.border,
                backgroundColor: selected
                  ? colors.accentStrong
                  : pressed
                    ? colors.surfaceRaised
                    : colors.surface,
              },
            ]}
          >
            <Text style={[typography.body, { color: selected ? colors.onAccent : colors.text }]}>
              {t.categories[key]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const turnOnLocation = async () => {
    if (await requestForegroundLocation(() => Linking.openSettings())) nearby.retry();
  };

  const savedRow = (which: 'home' | 'work', place: Place | undefined, divider: boolean) => {
    const title = which === 'home' ? t.home : t.work;
    if (!place) {
      return (
        <PlaceRow
          title={title}
          subtitle={which === 'home' ? t.setHomeHint : t.setWorkHint}
          glyph={which}
          placeholder
          onPress={() => input.current?.focus()}
          divider={divider}
          testID={`search-${which}`}
        />
      );
    }
    return (
      <PlaceRow
        title={title}
        subtitle={place.label}
        glyph={which}
        glyphColor={colors.accentText}
        onPress={() => choose(place, false, asStop)}
        onLongPress={() => offerRemove(which)}
        longPressLabel={t.removeTitle(title)}
        divider={divider}
        testID={`search-${which}`}
      />
    );
  };

  /** A business result shows its kind, distance and address; any other its label. */
  const subtitleOf = (place: Place): string | undefined => {
    if (place.source !== undefined) {
      const distance = near ? formatDistance(haversineMeters(near, place), units) : undefined;
      const line = t.businessResultLabel(
        categoryName(place.category),
        distance,
        place.address ?? (place.label !== place.name ? place.label : undefined),
      );
      return line || undefined;
    }
    return place.label !== place.name ? place.label : undefined;
  };

  const placeRows = (places: Place[], glyph: 'recent' | 'place', prefix: string) =>
    places.map((place, i) => (
      <PlaceRow
        key={place.id}
        title={place.name}
        subtitle={
          glyph === 'place'
            ? subtitleOf(place)
            : place.label !== place.name
              ? place.label
              : undefined
        }
        glyph={glyph}
        onPress={() => choose(place, true, asStop)}
        onLongPress={() => offerSave(place)}
        longPressLabel={t.saveTitle(place.name)}
        accessibilityHint={asStop ? t.stopResultHint : t.resultHint}
        divider={i > 0}
        testID={`${prefix}-${i}`}
      />
    ));

  let content;
  if (!searching && category !== null) {
    let body;
    if (nearby.status === 'error') {
      body = (
        <View style={{ gap: spacing.sm }} testID="category-unavailable">
          <View accessible accessibilityRole="alert" style={{ gap: spacing.xxs }}>
            <Text style={[typography.heading, { color: colors.text }]}>{t.unavailableTitle}</Text>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              {t.unavailableBody}
            </Text>
          </View>
          <Button
            label={t.retry}
            variant="secondary"
            onPress={nearby.retry}
            testID="category-retry"
          />
        </View>
      );
    } else if (nearby.status === 'no_location') {
      body = (
        <View style={{ gap: spacing.sm }} testID="category-no-location">
          <View accessible style={{ gap: spacing.xxs }}>
            <Text style={[typography.heading, { color: colors.text }]}>
              {t.categoryNoLocationTitle}
            </Text>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              {t.categoryNoLocationBody}
            </Text>
          </View>
          <Button
            label={t.turnOnLocation}
            variant="secondary"
            onPress={() => void turnOnLocation()}
            testID="category-location"
          />
        </View>
      );
    } else if (nearby.status === 'ready' && nearby.results.length > 0) {
      body = (
        <View style={{ gap: spacing.xs }}>
          <Card flush>
            {nearby.results.map(({ place, distanceMeters }, i) => (
              <PlaceRow
                key={place.id}
                title={place.name}
                subtitle={t.categoryResultLabel(
                  formatDistance(distanceMeters, units),
                  place.label !== place.name ? place.label : undefined,
                )}
                glyph="place"
                onPress={() => choose(place, true, asStop)}
                onLongPress={() => offerSave(place)}
                longPressLabel={t.saveTitle(place.name)}
                accessibilityHint={asStop ? t.stopResultHint : t.resultHint}
                divider={i > 0}
                testID={`category-result-${i}`}
              />
            ))}
          </Card>
          <PoweredByGeoapify />
        </View>
      );
    } else if (nearby.status === 'ready') {
      body = (
        <Text style={[typography.body, { color: colors.textSecondary }]} testID="category-empty">
          {t.categoryEmpty}
        </Text>
      );
    } else {
      body = (
        <View
          style={[styles.row, { gap: spacing.xs }]}
          accessible
          accessibilityLabel={t.categoryLoading}
        >
          <ActivityIndicator color={colors.accentText} />
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {t.categoryLoading}
          </Text>
        </View>
      );
    }
    content = (
      <>
        {chips}
        {body}
        <Text style={[typography.caption, styles.center, { color: colors.textSecondary }]}>
          {t.categoryPrivacyNote}
        </Text>
      </>
    );
  } else if (!searching) {
    content = (
      <>
        {chips}
        <Card flush>
          {savedRow('home', home, false)}
          {savedRow('work', work, true)}
        </Card>
        {recents.length > 0 ? (
          <Card title={t.recents} flush>
            {placeRows(recents, 'recent', 'recent')}
          </Card>
        ) : null}
        <Text style={[typography.caption, styles.center, { color: colors.textSecondary }]}>
          {t.privacyNote}
        </Text>
      </>
    );
  } else if (status === 'error') {
    content = (
      <View style={{ gap: spacing.sm, paddingTop: spacing.sm }} testID="search-unavailable">
        <View accessible accessibilityRole="alert" style={{ gap: spacing.xxs }}>
          <Text style={[typography.heading, { color: colors.text }]}>{t.unavailableTitle}</Text>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            {t.unavailableBody}
          </Text>
        </View>
        <Button label={t.retry} variant="secondary" onPress={retry} testID="search-retry" />
      </View>
    );
  } else if (results.length > 0) {
    content = (
      <View style={{ gap: spacing.xs }}>
        <Card flush>{placeRows(results, 'place', 'result')}</Card>
        {/* Geoapify finds these places; its free plan asks for this credit beside them. */}
        <PoweredByGeoapify />
        {/* Business results credit where they came from: Overture's data, TomTom's search. */}
        <BusinessCredits overture={hasOverture(results)} tomtom={hasTomtom(results)} />
      </View>
    );
  } else if (status === 'ready') {
    content = (
      <Text style={[typography.body, { color: colors.textSecondary, paddingTop: spacing.sm }]}>
        {t.noResults}
      </Text>
    );
  } else {
    content = (
      <View
        style={[styles.row, { gap: spacing.xs, paddingTop: spacing.sm }]}
        accessible
        accessibilityLabel={t.searching}
      >
        <ActivityIndicator color={colors.accentText} />
        <Text style={[typography.body, { color: colors.textSecondary }]}>{t.searching}</Text>
      </View>
    );
  }

  const search = (
    <View
      style={[
        styles.fill,
        {
          backgroundColor: colors.background,
          paddingTop: arrangement === 'stacked' ? 0 : insets.top,
          paddingLeft: insets.left,
          paddingRight: overlay || arrangement === 'stacked' ? insets.right : 0,
        },
      ]}
      testID="search"
    >
      <View style={[styles.column, { paddingHorizontal: spacing.sm, paddingTop: spacing.xs }]}>
        <View style={[styles.row, { gap: spacing.xs }]}>
          <IconButton
            icon="chevron-left"
            accessibilityLabel={strings.common.back}
            onPress={goBack}
          />
          <View
            style={[
              styles.row,
              styles.fill,
              {
                minHeight: Math.max(minTouchTarget, 52),
                borderRadius: radius.md,
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingLeft: spacing.sm,
                gap: spacing.xs,
              },
              styles.field,
            ]}
          >
            <Icon name="search" color={colors.textSecondary} size={20} />
            <TextInput
              ref={input}
              value={text}
              onChangeText={setText}
              onSubmitEditing={submit}
              autoFocus={seeded === null}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="never"
              placeholder={asStop ? t.stopPlaceholder : t.placeholder}
              placeholderTextColor={colors.textSecondary}
              accessibilityLabel={t.inputLabel}
              style={[typography.body, styles.fill, styles.input, { color: colors.text }]}
              testID="search-input"
            />
            {text.length > 0 ? (
              <IconButton
                icon="close"
                accessibilityLabel={t.clear}
                onPress={() => {
                  setText('');
                  input.current?.focus();
                }}
              />
            ) : null}
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.column,
          { padding: spacing.sm, paddingBottom: spacing.xl + insets.bottom, gap: spacing.md },
        ]}
      >
        {content}
      </ScrollView>
    </View>
  );

  // Phones: search fills the window from the top (so the keyboard never pushes the field off
  // screen) and no map is drawn. Wider layouts: search in the panel, a map beside or above it.
  if (overlay) return <AdaptiveShell map={search} panel={null} panelVisible={false} />;
  return <AdaptiveShell map={<SearchMap near={near} />} panel={search} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  column: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  field: { borderWidth: StyleSheet.hairlineWidth },
  input: { paddingVertical: 12 },
  center: { textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
