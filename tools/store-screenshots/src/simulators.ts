import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Picks the simulator device types and runtime for the screenshot sets, from
 * `xcrun simctl list devicetypes runtimes -j`. The store sets are named after the iPhone 18 Pro
 * Max (6.9") and iPhone 18 Pro (6.3"); an Xcode without them falls back to the newest Pro Max
 * or Pro it has, which has the same screen size class.
 */
export interface DeviceType {
  name: string;
  identifier: string;
  productFamily?: string;
}

export interface Runtime {
  identifier: string;
  version: string;
  platform?: string;
  name?: string;
  isAvailable?: boolean;
  supportedDeviceTypes?: { identifier: string }[];
}

export type SetName = '6.9' | '6.3';

const PREFERRED: Record<SetName, string> = {
  '6.9': 'iPhone 18 Pro Max',
  '6.3': 'iPhone 18 Pro',
};
const PATTERN: Record<SetName, RegExp> = {
  '6.9': /^iPhone (\d+) Pro Max$/,
  '6.3': /^iPhone (\d+) Pro$/,
};

export function pickDeviceType(types: readonly DeviceType[], set: SetName): DeviceType | undefined {
  const exact = types.find((t) => t.name === PREFERRED[set]);
  if (exact) return exact;
  let best: { type: DeviceType; generation: number } | undefined;
  for (const type of types) {
    const m = PATTERN[set].exec(type.name);
    if (!m) continue;
    const generation = Number(m[1]);
    if (!best || generation > best.generation) best = { type, generation };
  }
  return best?.type;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The newest available iOS runtime that can run `type`. */
export function pickRuntime(runtimes: readonly Runtime[], type: DeviceType): Runtime | undefined {
  return runtimes
    .filter(
      (r) =>
        r.isAvailable !== false &&
        (r.platform === 'iOS' || r.identifier.includes('SimRuntime.iOS')) &&
        (!r.supportedDeviceTypes ||
          r.supportedDeviceTypes.some((d) => d.identifier === type.identifier)),
    )
    .sort((a, b) => compareVersions(b.version, a.version))[0];
}

/** CLI: `tsx src/simulators.ts <simctl list json> <6.9|6.3>` prints `<device type id> <runtime id> <name>`. */
function main(): void {
  const [file, set] = process.argv.slice(2);
  if (!file || (set !== '6.9' && set !== '6.3')) {
    console.error('Usage: tsx src/simulators.ts <simctl-list.json> <6.9|6.3>');
    process.exitCode = 2;
    return;
  }
  const list = JSON.parse(readFileSync(file, 'utf8')) as {
    devicetypes?: DeviceType[];
    runtimes?: Runtime[];
  };
  const type = pickDeviceType(list.devicetypes ?? [], set);
  const runtime = type ? pickRuntime(list.runtimes ?? [], type) : undefined;
  if (!type || !runtime) {
    console.error(`No simulator for the ${set}" set.`);
    process.exitCode = 1;
    return;
  }
  console.log(`${type.identifier} ${runtime.identifier} ${type.name}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
