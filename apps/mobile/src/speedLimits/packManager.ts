import type { LatLng } from '@sightroute/core';
import { openPack, type Pack } from '@sightroute/speed-limits';

import { parsePackManifest, type PackEntry, type PackManifest } from './manifest';
import { nearBbox, statesAlong, statesNear } from './regions';
import type { InstalledPack, PackStoreState } from './packStore';

/**
 * Downloads, verifies, stores and opens the speed-limit packs (one per state, from the relay's
 * `/v1/packs/...`), and answers which open packs cover a point.
 *
 * - The manifest is asked for at most once a day ({@link MANIFEST_MAX_AGE_MS}), unless forced.
 * - Auto mode (Settings, on by default): the packs of the states around the driver, within
 *   {@link BORDER_MARGIN_M} of their bbox, and of the states a route passes, are downloaded on
 *   their own, on Wi-Fi only unless the driver allows cellular. Which states that is comes from
 *   the manifest's bboxes, with no network lookup. Packs the manifest has a newer version of are
 *   updated under the same rule.
 * - A download goes to a temporary file, is checked against the manifest's SHA-256 and opened
 *   before it replaces the old pack, so a partial or corrupt file is never used.
 * - The packs are read from disk only when a point is in a state's bbox, at most
 *   {@link MAX_OPEN_PACKS} at a time; reading is asynchronous, and until it finishes the pack
 *   simply doesn't answer (the live lookup does).
 */

export const MANIFEST_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** After a failed manifest request (offline, a timeout), ask again after this long. */
export const MANIFEST_RETRY_MS = 10 * 60 * 1000;
/** After a 404 (the relay has no packs yet), ask again after this long: they may be published. */
export const NO_PACKS_RETRY_MS = 60 * 60 * 1000;
/** Auto mode leaves a pack whose download failed alone for this long. */
export const FAILED_RETRY_MS = 6 * 60 * 60 * 1000;
/** Download a neighbouring state's pack within this distance of its bbox. */
export const BORDER_MARGIN_M = 30_000;
/** Auto mode looks again after this long, or sooner after moving this far. */
export const AUTO_CHECK_INTERVAL_MS = 5 * 60 * 1000;
export const AUTO_CHECK_DISTANCE_M = 10_000;
export const MAX_OPEN_PACKS = 4;
/** First bytes of a gzip stream: the HTTP stack did not inflate the transfer. */
const GZIP_MAGIC = [0x1f, 0x8b];

export type Connection = 'unmetered' | 'metered' | 'offline';

/** File operations on the packs directory; names are plain file names in it. */
export interface PackFileSystem {
  download(url: string, headers: Record<string, string>, name: string): Promise<void>;
  sha256(name: string): Promise<string>;
  read(name: string): Promise<Uint8Array>;
  /** Moves `from` over `to`, replacing it. */
  replace(from: string, to: string): Promise<void>;
  remove(name: string): void;
  exists(name: string): boolean;
}

export interface PackManagerDeps {
  fs: PackFileSystem;
  /** The relay base URL and app token; an empty URL means no relay (no packs). */
  relay(): { url: string; token: string };
  /** The manifest JSON, or 'none' when the relay has no packs (404). Rejects on other errors. */
  fetchManifest(url: string, headers: Record<string, string>): Promise<unknown | 'none'>;
  connection(): Promise<Connection>;
  settings(): { auto: boolean; wifiOnly: boolean };
  store: {
    getState(): PackStoreState;
    setState(partial: Partial<PackStoreState>): void;
  };
  /** Resolves once the stored list of installed packs has been read. */
  ready(): Promise<void>;
  now(): number;
}

export type InstallResult = 'installed' | 'current' | 'skipped' | 'failed';

export interface PackManager {
  /** The manifest, asked for again when older than a day (or when `force`). */
  refreshManifest(force?: boolean): Promise<PackManifest | null>;
  /**
   * Downloads a state's pack if it is missing or out of date. `user`: asked for in Settings, so
   * the Wi-Fi-only rule doesn't apply (a connection is still needed).
   */
  install(id: string, opts?: { user?: boolean }): Promise<InstallResult>;
  remove(id: string): void;
  /** Auto mode: the driver is at `point`. Throttled; safe to call on every fix, and
   * called again while parked, since Wi-Fi or new packs can arrive without the phone moving. */
  noteLocation(point: LatLng): Promise<void>;
  /** Auto mode: a route along `shape` is about to be driven. */
  noteRoute(shape: readonly LatLng[]): Promise<void>;
  /** The open packs that may cover a point; starts reading any that aren't open yet. */
  packsAt(lat: number, lon: number): Pack[];
  /** Forgets open packs (tests, and after the files change). */
  close(): void;
}

const fileOf = (id: string) => `${id}.srsl`;
const tempOf = (id: string) => `${id}.srsl.download`;

function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1];
}

function metres(a: LatLng, b: LatLng): number {
  const k = Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((b.lat - a.lat) * 111_195, (b.lon - a.lon) * 111_195 * k);
}

export function createPackManager(deps: PackManagerDeps): PackManager {
  const { fs, store } = deps;
  const open = new Map<string, { pack: Pack; usedAt: number }>();
  const loading = new Set<string>();
  /** Packs that failed to open: not retried until they are downloaded again. */
  const broken = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();
  let manifestRequest: Promise<PackManifest | null> | null = null;
  /** No manifest request before this (after a failed one). */
  let manifestRetryAt = Number.NEGATIVE_INFINITY;
  let lastAuto: { at: number; point: LatLng } | null = null;
  /** When auto mode last failed to download a pack, by state. */
  const failedAt = new Map<string, number>();
  /** States a route needed that weren't downloaded yet (no Wi-Fi then): tried again later. */
  const routeStates = new Set<string>();

  const headers = (): Record<string, string> => ({ 'X-Sightroute-Client': deps.relay().token });

  function setJob(id: string, job: 'queued' | 'downloading' | null): void {
    const jobs = { ...store.getState().jobs };
    if (job) jobs[id] = job;
    else delete jobs[id];
    store.setState({ jobs });
  }

  function setFailed(id: string, failed: boolean): void {
    const all = { ...store.getState().failed };
    if (failed) all[id] = true;
    else delete all[id];
    store.setState({ failed: all });
  }

  async function refreshManifest(force = false): Promise<PackManifest | null> {
    await deps.ready();
    const state = store.getState();
    const now = deps.now();
    // With no manifest there is nothing to keep for a day, whatever the last answer was.
    const fresh = state.manifest !== null && now - state.manifestCheckedAt < MANIFEST_MAX_AGE_MS;
    if (!force && (fresh || now < manifestRetryAt)) return state.manifest;
    // Asked for in Settings: let auto mode look again at what it brings, without waiting its turn.
    if (force) lastAuto = null;
    const { url } = deps.relay();
    if (!url) return state.manifest;
    manifestRequest ??= (async () => {
      try {
        const body = await deps.fetchManifest(`${url}/v1/packs/manifest.json`, headers());
        if (body === 'none') {
          manifestRetryAt = deps.now() + NO_PACKS_RETRY_MS;
          store.setState({ manifestCheckedAt: deps.now(), unavailable: true });
          return store.getState().manifest;
        }
        const manifest = parsePackManifest(body);
        if (!manifest) throw new TypeError('Invalid pack manifest');
        store.setState({ manifest, manifestCheckedAt: deps.now(), unavailable: false });
        return manifest;
      } catch {
        // Offline or a timeout: try again in a few minutes; keep using what is on the phone.
        manifestRetryAt = deps.now() + MANIFEST_RETRY_MS;
        store.setState({ unavailable: true });
        return store.getState().manifest;
      } finally {
        manifestRequest = null;
      }
    })();
    return manifestRequest;
  }

  function isCurrent(entry: PackEntry): boolean {
    const have = store.getState().installed[entry.id];
    return have !== undefined && have.sha256 === entry.sha256 && fs.exists(fileOf(entry.id));
  }

  async function downloadVerified(entry: PackEntry): Promise<boolean> {
    const base = `${deps.relay().url}/v1/packs/${entry.id}.srsl`;
    const temp = tempOf(entry.id);
    // The relay sends gzip, which the phone's HTTP stack inflates. If it ever doesn't, the file
    // starts with the gzip magic: ask again for the raw pack.
    for (const url of [base, `${base}?encoding=identity`]) {
      fs.remove(temp);
      await fs.download(url, headers(), temp);
      if ((await fs.sha256(temp)).toLowerCase() === entry.sha256) return true;
      const bytes = await fs.read(temp);
      if (!isGzip(bytes)) break;
    }
    fs.remove(temp);
    return false;
  }

  async function doInstall(first: PackEntry): Promise<InstallResult> {
    let entry = first;
    setJob(entry.id, 'downloading');
    try {
      if (!(await downloadVerified(entry))) {
        // The pack may have been republished since this manifest was read (monthly): read the
        // manifest again and, if this state changed, try once more.
        const fresh = (await refreshManifest(true))?.states.find((s) => s.id === entry.id);
        if (!fresh || fresh.sha256 === entry.sha256 || !(await downloadVerified(fresh))) {
          throw new Error('Pack does not match its manifest');
        }
        entry = fresh;
      }
      const temp = tempOf(entry.id);
      // Opening reads the header: a file this app can't read never replaces a working one.
      openPack(await fs.read(temp));
      await fs.replace(temp, fileOf(entry.id));
      const { id, code, name, version, sha256, bytes, bbox } = entry;
      const installed: InstalledPack = { id, code, name, version, sha256, bytes, bbox };
      store.setState({ installed: { ...store.getState().installed, [id]: installed } });
      open.delete(id);
      broken.delete(id);
      failedAt.delete(id);
      routeStates.delete(id);
      setFailed(id, false);
      return 'installed';
    } catch {
      fs.remove(tempOf(entry.id));
      failedAt.set(entry.id, deps.now());
      setFailed(entry.id, true);
      return 'failed';
    } finally {
      setJob(entry.id, null);
    }
  }

  async function mayDownload(user: boolean): Promise<boolean> {
    const connection = await deps.connection().catch((): Connection => 'offline');
    if (connection === 'offline') return false;
    return user || !deps.settings().wifiOnly || connection === 'unmetered';
  }

  function install(id: string, opts: { user?: boolean } = {}): Promise<InstallResult> {
    const user = opts.user === true;
    if (store.getState().jobs[id]) return Promise.resolve('skipped');
    setJob(id, 'queued');
    const run = queue
      .then(async (): Promise<InstallResult> => {
        await deps.ready();
        const manifest = await refreshManifest(user && !store.getState().manifest);
        const entry = manifest?.states.find((s) => s.id === id);
        if (!entry) return 'skipped';
        if (isCurrent(entry)) return 'current';
        if (!(await mayDownload(user))) return 'skipped';
        return doInstall(entry);
      })
      .finally(() => {
        if (store.getState().jobs[id] === 'queued') setJob(id, null);
      });
    queue = run.catch(() => undefined);
    return run;
  }

  /**
   * Auto mode: these states, states a route needed earlier, and updates of every pack on the
   * phone; not a state whose download failed in the last {@link FAILED_RETRY_MS}.
   */
  async function autoInstall(wanted: PackEntry[]): Promise<void> {
    const manifest = store.getState().manifest;
    const pendingRoute = (manifest?.states ?? []).filter((s) => routeStates.has(s.id));
    const installed = store.getState().installed;
    const outdated = (manifest?.states ?? []).filter(
      (s) => installed[s.id] !== undefined && installed[s.id]!.sha256 !== s.sha256,
    );
    const ids = [...new Set([...wanted, ...pendingRoute, ...outdated].map((s) => s.id))];
    const now = deps.now();
    const todo = ids.filter((id) => {
      const entry = manifest?.states.find((s) => s.id === id);
      const failed = failedAt.get(id);
      if (failed !== undefined && now - failed < FAILED_RETRY_MS) return false;
      return entry !== undefined && !isCurrent(entry);
    });
    if (todo.length === 0 || !(await mayDownload(false))) return;
    for (const id of todo) await install(id);
  }

  function load(id: string): void {
    if (loading.has(id) || broken.has(id)) return;
    loading.add(id);
    fs.read(fileOf(id))
      .then((bytes) => {
        if (store.getState().installed[id] === undefined) return;
        open.set(id, { pack: openPack(bytes), usedAt: deps.now() });
        while (open.size > MAX_OPEN_PACKS) {
          let oldest: string | undefined;
          for (const [key, v] of open) {
            if (oldest === undefined || v.usedAt < open.get(oldest)!.usedAt) oldest = key;
          }
          open.delete(oldest!);
        }
      })
      .catch(() => {
        broken.add(id);
      })
      .finally(() => loading.delete(id));
  }

  return {
    refreshManifest,
    install,
    remove(id) {
      routeStates.delete(id);
      open.delete(id);
      broken.delete(id);
      fs.remove(fileOf(id));
      fs.remove(tempOf(id));
      const installed = { ...store.getState().installed };
      delete installed[id];
      store.setState({ installed });
      setFailed(id, false);
    },
    async noteLocation(point) {
      if (!deps.settings().auto) return;
      await deps.ready();
      const now = deps.now();
      if (
        lastAuto &&
        now - lastAuto.at < AUTO_CHECK_INTERVAL_MS &&
        metres(lastAuto.point, point) < AUTO_CHECK_DISTANCE_M
      ) {
        return;
      }
      lastAuto = { at: now, point };
      const manifest = await refreshManifest();
      if (!manifest) return;
      await autoInstall(statesNear(manifest.states, point, BORDER_MARGIN_M));
    },
    async noteRoute(shape) {
      if (!deps.settings().auto || shape.length === 0) return;
      const manifest = await refreshManifest();
      if (!manifest) return;
      const along = statesAlong(manifest.states, shape, BORDER_MARGIN_M);
      // Remembered until downloaded, so a route planned on cellular gets its states on Wi-Fi.
      for (const s of along) if (!isCurrent(s)) routeStates.add(s.id);
      await autoInstall(along);
    },
    packsAt(lat, lon) {
      const found: Pack[] = [];
      const p = { lat, lon };
      for (const pack of Object.values(store.getState().installed)) {
        if (!nearBbox(pack.bbox, p, 100)) continue;
        const hit = open.get(pack.id);
        if (hit) {
          hit.usedAt = deps.now();
          found.push(hit.pack);
        } else {
          load(pack.id);
        }
      }
      return found;
    },
    close() {
      open.clear();
      broken.clear();
    },
  };
}
