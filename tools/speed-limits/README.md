# Speed-limit packs

Turns OpenStreetMap road data into small per-state packs of posted speed limits that the app
can download and query on the phone, with no network lookup while driving.

Status: in use. The `Speed-limit packs: publish` workflow builds all 50 states and DC monthly,
writes `manifest.json` and uploads them to R2, which the relay serves; the app reads them before
the live lookup. See [docs/speed-limit-packs.md](../../docs/speed-limit-packs.md). The
`Speed-limit packs` workflow still builds four sample states to measure sizes and coverage.

## Run it locally

Needs [osmium-tool](https://osmcode.org/osmium-tool/) (`apt install osmium-tool`,
`brew install osmium-tool`).

```sh
curl -LO https://download.geofabrik.de/north-america/us/delaware-latest.osm.pbf
npm run build -w tools/speed-limits -- build --pbf delaware-latest.osm.pbf --state delaware --out packs
npm run build -w tools/speed-limits -- summary --dir packs
npm test -w tools/speed-limits
```

`manifest --dir packs --version YYYY-MM-DD [--require-all] [--previous old.json]` writes
`packs/manifest.json`: per state its raw and gzip sizes, the raw SHA-256, the bbox of its tiles
and the format version. With `--previous`, states not in `packs` keep their entry from
`old.json` (the publish workflow passes the manifest in the bucket).

`fetch --state delaware --out delaware.osm.pbf --cache osm-cache` downloads a state's extract
the way the publish workflow does: Geofabrik, then openstreetmap.fr's state extract, then a
padded-bbox cut of openstreetmap.fr's Census region (`src/sources.ts`; see
[docs/speed-limit-packs.md](../../docs/speed-limit-packs.md#refresh)). Keep `--cache` for a
whole run: it holds the filtered regions and the Geofabrik failure count.

`build` writes `packs/delaware.srsl` (raw), `packs/delaware.srsl.gz` (what the phone would
download) and `packs/delaware.stats.json`. It runs:

```sh
osmium tags-filter in.osm.pbf w/highway=motorway,motorway_link,…,service -o roads.osm.pbf
osmium export roads.osm.pbf -f geojsonseq --geometry-types=linestring -x print_record_separator=false -a id -o -
```

and streams the export into the packer. `--input file.geojsonseq` (or `-` for stdin) skips
osmium. `summary --us-pbf-bytes <n>` adds the whole-US estimate.

## What goes in

Roads tagged `highway=` motorway, trunk, primary, secondary, tertiary (and their `_link`s),
unclassified, residential, living_street or service, that have a usable `maxspeed`,
`maxspeed:forward` or `maxspeed:backward`. `area=yes` ways are skipped. Every road of these
classes counts toward coverage, tagged or not.

`maxspeed` is turned into mph (`src/maxspeed.ts`):

| Value                           | Result                                                       |
| ------------------------------- | ------------------------------------------------------------ |
| `35 mph`                        | 35                                                           |
| `35` (bare, ≤ 85)               | 35 mph, flagged "unit assumed"                               |
| `100` (bare, > 85)              | km/h → 62 mph, flagged "unit assumed"                        |
| `50 km/h`, `10 knots`           | converted, rounded                                           |
| `none`                          | "no limit" (255)                                             |
| `signals`, `variable`           | "variable" (254)                                             |
| `US:urban`, `US:CA:rural`, walk | no number; left for legal defaults later                     |
| `35;45`, `25-35 mph`            | the lowest                                                   |
| `:forward` / `:backward`        | stored per direction (one extra byte, only when they differ) |
| `oneway=-1`                     | the way is reversed so "forward" is the direction of travel  |

The OSM wiki says a bare number is km/h and US values should say `mph`. Every US sign is in mph,
so a bare US number is far more likely a missing unit than km/h (a bare `35` read as km/h would
show 22 mph). No posted US limit is above 85 mph, so bigger bare numbers are taken as km/h. The
summary counts each form per state, so the rule can be revisited with data.

## Format, version 1

Little-endian. Coordinates are integers in 1e-5 degrees (about 1.1 m). Full spec in
`src/format.ts`.

- **Header** (32 bytes): magic `SRSL`, version `1`, header size, tile size (5000 = 0.05°,
  about 5.5 km), grid origin and size, tile count, road-piece count.
- **Tile directory**: 12 bytes per non-empty tile (`key = row × cols + col`, offset, length),
  sorted by key, so the phone binary-searches it and decodes only the tiles near it.
- **Tile body**: varint road count, then per road: limit byte (mph; 0 unknown, 254 variable,
  255 none), flags byte (4-bit road class, oneway, has-backward-limit, unit-assumed), optional
  backward limit byte, varint point count, and zigzag-varint deltas of the points (the first
  from the tile's south-west corner).
- Geometry is simplified with Douglas–Peucker at 5 m (in local metres) before quantizing.
- A road is stored in every tile one of its segments passes through, so a long straight
  segment is found even in a tile that holds none of its points.

**Compression: gzip** (proposed; not yet tried in the app, which has no inflater today). The
workflow reports gzip -9 and Brotli 11 sizes. gzip is the cheaper one to decode on the phone: a
small pure-JS inflater (such as fflate) or the platform's zlib; the iOS/Android HTTP stacks
also decode it on the fly if the server sends `Content-Encoding: gzip`. Brotli is usually
smaller, but needs a much larger JS decoder in a React Native app. Revisit if the measured
difference is large. The whole file is compressed, so the phone inflates it once after download
and keeps the raw pack: its on-device size is the raw size, and the download size is the gzip
size.

`src/decode.ts` (with `format.ts`, `varint.ts` and `geometry.ts`) has no dependencies and no
Node imports, so the app can copy it: `openPack(bytes)` reads the header,
`nearestLimit(pack, lat, lon, heading?, options?)` returns the limit of the nearest road within
30 m (`maxDistanceM`); `maxHeadingOffDeg` skips roads not lined up with the heading.
With a heading it prefers roads lined up with the direction of travel, skips the opposite
carriageway of a divided road, and picks the direction-specific limit.

## Privacy and licence

- The packs are built only from public OpenStreetMap data. Nothing about users goes in.
- The app downloads a whole state at a time, so the server only learns which state a pack was
  requested for, not where the phone is or where it goes. Lookups happen on the phone.
- OpenStreetMap data is © OpenStreetMap contributors, under the
  [Open Database License](https://www.openstreetmap.org/copyright). A pack is a derived
  database, so wherever it is distributed or shown, credit "© OpenStreetMap contributors" and
  keep it under the ODbL.
