# Speed-limit packs

Posted speed limits from OpenStreetMap, packed per state and kept on the phone, so the speed
limit sign can show the limit at once, offline and without spending Geoapify credits.

## How the app uses them

The sign's limit comes from, in order:

1. **The route** (route mode, on route): the limits in the route response, as before. Packs are
   not used here.
2. **A pack on the phone** (Drive mode, off route, rerouting): `nearestLimit` on the packs whose
   bbox holds the fix (`apps/mobile/src/speedLimits/packLookup.ts`). Strict on purpose, because
   packs hold only roads with a tagged limit (motorways about 70 to 77 % of their length, main
   roads 37 to 61 %, residential streets 5 to 9 %), so the nearest packed road is not always
   the one being driven:
   - within 20 m of the fix, and when moving, lined up with the heading within 30°;
   - a new value is shown once two lookups in a row agree (lookups at most once a second);
   - after the last hit it is kept 3 s, so one missed lookup doesn't flip the sign;
   - when stopped or slow (below 2 m/s, or no heading), no lookup is made and no new road is
     taken up: a confirmed limit stays on at a red light, and nothing new appears while parked.
3. **The live lookup** (`/v1/speedlimit`, Geoapify Map Matching, 1 credit): only when no pack has
   the road or its limit for 3 s. While a pack answers, the live controller is paused, not
   cleared: it keeps its trace and any answer it holds, and sends nothing, so it never asks more
   often than it would on its own.

The readout carries `source: 'route' | 'pack' | 'live'` for tests; the sign looks the same.

A bare `maxspeed` with no unit is stored in mph by the builder (or converted from km/h when
above 85), flagged "unit assumed". The app shows that number like any other: the conversion was
decided at build time, and the flag is kept on the lookup result for tests and later tuning.

**Performance.** A pack is opened by reading its header only; tiles (0.05°) are decoded when a
lookup needs them, kept in an LRU of 64 per pack, and one neighbouring tile is decoded between
fixes so the next tile is usually ready. Each decoded road keeps its bounding box, so a lookup
skips roads out of reach. In Node, on a synthetic tile denser than any real one (300 roads of 60
points, 55 KB), the first decode takes about 4 ms and a lookup about 0.2 ms
(`tests/speedLimitsPackLookup.test.ts`). Hermes on a phone is slower; check on a device.

## On the phone

`apps/mobile/src/speedLimits/`:

- `packManager.ts`: manifest at most once a day (10 minutes after a failed request, an hour after a 404), downloads,
  SHA-256 check, atomic replace, opening packs (at most 4 at a time). It waits for the stored list
  of installed packs to load before deciding anything. A pack whose download failed is left alone
  by auto mode for 6 hours (a tap in Settings still tries). A pack that fails its SHA-256 check
  makes it read the manifest again and retry once, for a pack republished since the manifest
  was read.
- `packStore.ts`: what is installed (persisted in AsyncStorage), download state.
- `packFiles.ts`: files in `<documents>/speed-limit-packs/` (not the cache, which the OS may
  clear). A download goes to `{state}.srsl.download`, is checked against the manifest's SHA-256
  and opened, then moved over `{state}.srsl`.
- `network.ts`: Wi-Fi or Ethernet is unmetered; cellular and anything unknown is metered
  (`expo-network`, a native module: it needs a new development or store build).
- `speedLimitFeed.ts`, `useSpeedLimit.ts`: pack first, live second.

**Automatic downloads** (Settings → Driving → Offline speed limits, on by default, Wi-Fi only by
default): the states whose bbox holds the phone or is within 30 km of it, and the states a route
passes through (sampled every 2 km), worked out from the manifest's bboxes with no network
lookup. Bboxes overlap, so this can fetch a neighbour that the phone isn't really near; packs are
small (Delaware 126 KB, Texas and California about 4 MB). Packs with a newer version in the
manifest are updated under the same rule. A route's states that couldn't be downloaded when the
trip started (no Wi-Fi) are remembered for the session and fetched at the next check on Wi-Fi. The map home and trips trigger it, only while the
speed limit sign is on. A state tapped in Settings downloads on any connection.

**Settings → Offline speed limits** lists the states on the phone with their size and a Delete
button, the storage used, every state with its download size and status, the automatic and
Wi-Fi-only switches, and the OpenStreetMap credit.

## Format

`SRSL` version 1; see `tools/speed-limits/README.md` and `tools/speed-limits/src/format.ts`. The
app imports the decoder from `@sightroute/speed-limits` (`src/decode.ts` and the three files it
uses have no dependencies).

`manifest.json` (`tools/speed-limits/src/manifest.ts`):

```json
{
  "manifestVersion": 1,
  "generatedAt": "2027-01-03T06:40:00.000Z",
  "license": "ODbL-1.0",
  "attribution": "© OpenStreetMap contributors",
  "states": [
    {
      "id": "delaware",
      "code": "DE",
      "name": "Delaware",
      "version": "2027-01-03",
      "format": 1,
      "bytes": 126000,
      "gzipBytes": 101000,
      "sha256": "…",
      "bbox": [-75.8, 38.45, -75.05, 39.85]
    }
  ]
}
```

`sha256` is of the raw pack, which is what the phone has after its HTTP stack inflates the gzip
transfer. `bbox` is the outer edge of the pack's non-empty tiles.

## Hosting

**Choice: an R2 bucket served through the relay** (`/v1/packs/manifest.json`,
`/v1/packs/{state}.srsl`), not a public R2 domain:

- R2 has no egress fees, including reads through a Worker binding (R2 pricing, Dec 2026). Each
  download is one Class B read; 10 million a month are free. Storage is about 85 MB (raw and gzip
  of every state), well inside the 10 GB free.
- The relay already has the app token, the per-client rate limit and no logging; a public bucket
  would need its own custom domain and would serve anyone.
- Worker requests count toward the Workers plan's daily requests (100,000 a day free): a phone
  makes at most one manifest request a day plus a few pack downloads a month.

The bucket holds `v1/manifest.json`, `v1/{state}.srsl` and `v1/{state}.srsl.gz`.

**Compression.** When the phone accepts gzip, the relay sends the `.gz` object as stored with
`Content-Encoding: gzip` and `encodeBody: "manual"` (Workers `Response` docs), and the phone's
HTTP stack inflates it, so the app needs no unzip code. Checked locally with `wrangler dev` and
local R2: the wire bytes are the stored gzip file, `curl --compressed` gets the raw pack back
byte for byte, and `Accept-Encoding: identity` gets the raw object. Not yet checked on a phone:
iOS (`URLSession`) and Android (OkHttp, which `expo-file-system` uses) both decode gzip
transparently when they asked for it, which they do by default. If a phone ever receives the gzip
bytes, the SHA-256 check fails, the app sees the gzip magic and asks again with
`?encoding=identity` for the raw pack. Gzip saves about 20 % (whole US about 38 MB instead of
47 MB).

Without the `PACKS` binding, every pack route answers 404, the manifest request reads as "no
packs", and the app uses the live lookup as before.

## Refresh

`.github/workflows/speed-limit-packs-publish.yml`: monthly (05:17 UTC on the 3rd) and by hand.
It checks the 51 Geofabrik extract names against Geofabrik's index (skipped if the index is
unreachable), then gets each state one at a time with the project's User-Agent, builds its pack
and deletes the extract, writes the manifest, keeps everything as a 30-day artifact, and, when
uploading is on, uploads the packs that built and then the manifest. Expect 1 to 2 hours. Packs
are replaced in place: a phone that fetched the old manifest and gets a new pack fails the
SHA-256 check and tries again on its next check.

**Where the OSM data comes from** (`tools/speed-limits/src/sources.ts`, `fetch.ts`), per state,
first that works:

1. Geofabrik's state extract (about 11 GB for all states). After 3 Geofabrik failures in a row
   the rest of the run skips Geofabrik, so a Geofabrik that refuses GitHub's runners (as on
   2026-12-21: refused and reset connections all day) costs a few minutes, not hours.
2. openstreetmap.fr's state extract, for the ten states it publishes (California, Colorado,
   Florida, Georgia, Illinois, Michigan, New York, North Carolina, Texas, Virginia).
3. A cut from openstreetmap.fr's region extract. Its regions are the Census regions (checked
   against its region polygons): `us-northeast` 2.0 GB, `us-midwest` 2.8 GB, `us-south` 4.6 GB,
   `us-west` 3.8 GB (lower 48 only), sizes of December 2026. Each region is downloaded at most
   once per run, checked against its `.md5`, filtered to the road classes we read (about a
   quarter of its size: us-northeast 2.0 GB to 0.53 GB, in about 2 minutes) and the raw file
   deleted at once, so at most one raw region is on disk next to the filtered ones (GitHub's
   runners have about 14 GB free). The state is cut out with `osmium extract` by its bbox (from
   the Census Bureau's cartographic state boundaries, via `us-atlas`) padded by 0.1° on every
   side, keeping whole ways.

**A pack cut by bbox also holds roads of neighbouring states** that fall in the box (from the
same region only). Those roads and limits are real, so lookups stay right, but the pack is
bigger and its manifest bbox wider, so automatic downloads fetch it for more phones near the
border. New York cut from us-northeast: 3.4 MB instead of 1.7 MB (220,195 roads kept instead
of 118,944: much of New Jersey, Connecticut and northern Pennsylvania). The next month's run
from Geofabrik puts it back. Roads of a neighbour in another region stop at the region's edge.

**Alaska and Hawaii come from Geofabrik only**: openstreetmap.fr has no region for them (only
`north-america`, 21 GB, more than a runner's disk).

**Partial runs.** A state that fails (no source answered, or its build failed) is skipped and
listed in the job summary, which also lists each state's source. The packs that built are
published; before writing the manifest the workflow reads the one in the bucket, and every
state not built in this run keeps its previous entry unchanged (its pack is still in the bucket,
so phones keep using it). If that manifest can't be read for any reason other than "not found"
(the first publish), the job stops before uploading anything. The job fails, after uploading,
when more than 5 states failed.

`.github/workflows/speed-limit-packs.yml` stays as the four-state measurement run.

## Owner setup

1. **Create the bucket** (once): `cd workers/relay && npx wrangler r2 bucket create sightroute-packs`
   (or in the dashboard: R2 → Create bucket). R2 must be enabled on the account (free tier, a
   payment method may be required).
2. **Bind it to the relay**: in `workers/relay/wrangler.toml`, uncomment the `[[r2_buckets]]`
   block (`binding = "PACKS"`, `bucket_name = "sightroute-packs"`), and deploy the relay
   (**Deploy relay** workflow). Deploying with the block uncommented before the bucket exists fails.
3. **Let the workflow upload**:
   - repository secret `CLOUDFLARE_API_TOKEN` must also allow **Workers R2 Storage: Edit** (the
     relay deploy token may not; add the permission or use a second token), and
     `CLOUDFLARE_ACCOUNT_ID` must be set (the relay deploy already uses both);
   - repository variable `SPEED_LIMIT_PACKS_UPLOAD` = `true` for the monthly run;
   - optional repository variable `SPEED_LIMIT_PACKS_BUCKET` if the bucket has another name.
4. **First publish**: run **Speed-limit packs: publish** by hand with "upload" ticked. Schedules
   run only from the default branch, so the monthly run starts once this is merged there.
5. **Ship an app build**: `expo-network` is a new native module, so the app needs a new
   development build and store build (an over-the-air update is not enough).
6. **Check on a phone**: Settings → Driving → Offline speed limits lists the states; download
   one, drive in Drive mode and confirm the sign shows a limit in airplane mode.

## Costs

At 10,000 active phones: about 10,000 manifest requests a day (Workers free tier: 100,000) and
perhaps 30,000 pack downloads a month (R2 Class B: 10 million free; egress free). Storage about
0.1 GB. Expected cost: $0. Every pack lookup that answers saves a Geoapify credit that the live
lookup would have spent.

## Privacy and licence

A pack request says which state, nothing else; see flow 8 in `docs/privacy-data-flows.md`.
Lookups run on the phone. The packs are a derived database of OpenStreetMap, © OpenStreetMap
contributors, under the ODbL: the Offline speed limits screen and the About screen credit it, and
the manifest carries the licence and attribution.

## Not verified until a device test

- gzip transfer decoding on iOS and Android through `File.downloadFileAsync`;
- `expo-network` reporting Wi-Fi vs cellular, including on a VPN;
- lookup and first-decode timing on Hermes (the Node numbers above);
- `File.move(..., { overwrite: true })` replacing a pack in place on both platforms;
- how often the strict lookup leaves residential streets to the live lookup in real driving;
- known gap: an untagged road within 20 m of, and parallel to, a tagged one (a frontage road
  beside a freeway) can still show the tagged road's limit.
