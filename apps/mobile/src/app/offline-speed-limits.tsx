import { router } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';

import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ListRow } from '../components/ListRow';
import { Screen } from '../components/Screen';
import { Toggle } from '../components/Toggle';
import { drivingStrings } from '../i18n/driving';
import { useLanguage } from '../i18n/language';
import type { PackEntry } from '../speedLimits/manifest';
import { getPackManager } from '../speedLimits/packs';
import { installedBytes, usePackStore, type InstalledPack } from '../speedLimits/packStore';
import { useSettings } from '../state/settings';
import { useTheme } from '../theme/useTheme';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/settings');
}

function InstalledRow({ pack, divider }: { pack: InstalledPack; divider: boolean }) {
  const t = drivingStrings.packs;
  return (
    <ListRow
      title={pack.name}
      subtitle={t.installedDetail(t.size(pack.bytes), pack.version)}
      divider={divider}
      testID={`pack-installed-${pack.id}`}
      right={
        <Button
          label={t.delete}
          variant="ghost"
          accessibilityLabel={t.deleteLabel(pack.name)}
          accessibilityHint={t.deleteHint}
          onPress={() => getPackManager().remove(pack.id)}
          testID={`pack-delete-${pack.id}`}
        />
      }
    />
  );
}

function StateRow({ entry, divider }: { entry: PackEntry; divider: boolean }) {
  const t = drivingStrings.packs;
  const have = usePackStore((s) => s.installed[entry.id]);
  const job = usePackStore((s) => s.jobs[entry.id]);
  const failed = usePackStore((s) => s.failed[entry.id] === true);
  const current = have?.sha256 === entry.sha256;
  const value = job
    ? t.status[job]
    : failed
      ? t.status.failed
      : current
        ? t.status.downloaded
        : have
          ? t.status.update
          : undefined;
  return (
    <ListRow
      title={entry.name}
      subtitle={t.downloadSize(t.size(entry.gzipBytes))}
      value={value}
      kind="action"
      accessibilityHint={current || job ? undefined : t.downloadHint}
      onPress={
        current || job ? undefined : () => void getPackManager().install(entry.id, { user: true })
      }
      divider={divider}
      testID={`pack-state-${entry.id}`}
    />
  );
}

/** Settings → Offline speed limits: the state packs on the phone, and downloading more. */
export default function OfflineSpeedLimitsScreen() {
  useLanguage();
  const { colors, spacing, typography } = useTheme();
  const t = drivingStrings.packs;
  const auto = useSettings((s) => s.speedLimitPacksAuto);
  const wifiOnly = useSettings((s) => s.speedLimitPacksWifiOnly);
  const set = useSettings((s) => s.set);
  const installed = usePackStore((s) => s.installed);
  const manifest = usePackStore((s) => s.manifest);
  const unavailable = usePackStore((s) => s.unavailable);

  // The list of states, at most once a day (at once when there is none yet).
  useEffect(() => {
    void getPackManager().refreshManifest(!usePackStore.getState().manifest);
  }, []);

  const packs = Object.values(installed).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Screen title={t.title} onBack={goBack} testID="offline-speed-limits">
      <Text style={[typography.body, { color: colors.textSecondary }]}>{t.intro}</Text>

      <Card flush>
        <Toggle
          label={t.auto}
          description={t.autoHint}
          value={auto}
          onValueChange={(v) => set({ speedLimitPacksAuto: v })}
          testID="setting-packs-auto"
        />
        <Toggle
          label={t.wifiOnly}
          description={t.wifiOnlyHint}
          value={wifiOnly}
          onValueChange={(v) => set({ speedLimitPacksWifiOnly: v })}
          divider
          testID="setting-packs-wifi-only"
        />
      </Card>

      <Card title={t.onPhone} flush>
        {packs.length === 0 ? (
          <Text style={[typography.body, { color: colors.textSecondary, padding: spacing.sm }]}>
            {t.none}
          </Text>
        ) : (
          packs.map((p, i) => <InstalledRow key={p.id} pack={p} divider={i > 0} />)
        )}
      </Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]} testID="packs-storage">
        {t.storage(t.size(installedBytes(installed)))}
      </Text>

      <Card title={t.download} flush>
        {manifest && manifest.states.length > 0 ? (
          manifest.states.map((entry, i) => (
            <StateRow key={entry.id} entry={entry} divider={i > 0} />
          ))
        ) : (
          <View style={{ gap: spacing.xs, padding: spacing.sm }}>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              {unavailable || !manifest ? t.unavailable : t.none}
            </Text>
            <Button
              label={t.retry}
              variant="secondary"
              onPress={() => void getPackManager().refreshManifest(true)}
              testID="packs-retry"
            />
          </View>
        )}
      </Card>
      <Text style={[typography.caption, { color: colors.textSecondary }]}>{t.credit}</Text>
    </Screen>
  );
}
