import { Directory, File, Paths } from 'expo-file-system';

import type { PackFileSystem } from './packManager';

/**
 * The packs live in the app's documents directory (`speed-limit-packs/`), not the cache: the OS
 * may clear the cache, and a pack the driver chose to keep offline should stay until they
 * delete it.
 */
export const PACKS_DIR_NAME = 'speed-limit-packs';

function dir(): Directory {
  const d = new Directory(Paths.document, PACKS_DIR_NAME);
  d.create({ intermediates: true, idempotent: true });
  return d;
}

export const expoPackFileSystem: PackFileSystem = {
  async download(url, headers, name) {
    await File.downloadFileAsync(url, new File(dir(), name), { headers, idempotent: true });
  },
  sha256: (name) => new File(dir(), name).digest('SHA-256'),
  read: (name) => new File(dir(), name).bytes(),
  async replace(from, to) {
    await new File(dir(), from).move(new File(dir(), to), { overwrite: true });
  },
  remove(name) {
    const f = new File(dir(), name);
    if (f.exists) f.delete();
  },
  exists: (name) => new File(dir(), name).exists,
};
