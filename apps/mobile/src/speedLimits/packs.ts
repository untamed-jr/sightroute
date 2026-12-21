import { relayConfig } from '../api/relay';
import { useSettings } from '../state/settings';
import { currentConnection } from './network';
import { expoPackFileSystem } from './packFiles';
import { createPackManager, type PackManager } from './packManager';
import { usePackStore } from './packStore';

const MANIFEST_TIMEOUT_MS = 15_000;

/** GET the manifest with the app token; 'none' on 404 (the relay has no packs bucket). */
async function fetchManifest(url: string, headers: Record<string, string>): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { ...headers, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (res.status === 404) return 'none';
    if (!res.ok) throw new Error(`Pack manifest: HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Resolves once the stored list of installed packs has been read from AsyncStorage. */
function packStoreReady(): Promise<void> {
  if (usePackStore.persist.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = usePackStore.persist.onFinishHydration(() => {
      unsubscribe();
      resolve();
    });
    // It may have finished between the check and the subscription.
    if (usePackStore.persist.hasHydrated()) {
      unsubscribe();
      resolve();
    }
  });
}

let shared: PackManager | undefined;

/** The app's one pack manager, shared by the phone's trip screen and CarPlay. */
export function getPackManager(): PackManager {
  shared ??= createPackManager({
    fs: expoPackFileSystem,
    relay: relayConfig,
    fetchManifest,
    connection: currentConnection,
    settings: () => {
      const s = useSettings.getState();
      return { auto: s.speedLimitPacksAuto, wifiOnly: s.speedLimitPacksWifiOnly };
    },
    store: usePackStore,
    ready: packStoreReady,
    now: Date.now,
  });
  return shared;
}
