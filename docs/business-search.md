# Business search

People search for businesses by name, as in any navigation app ("wawa", "joe's pizza", "home depot"). Sightroute answers from its own copy of the Overture Maps Places data. When that copy has no match, the app looks the text up as a place name through Geoapify, or LocationIQ when Geoapify is busy.

TomTom was once a second source for thin answers. It was removed on 2026-12-22: its [terms](https://docs.tomtom.com/legal/terms-and-conditions) (updated 2026-12-01, clause 2.1 and the definitions of "Navigation Functionality" and "Automotive Usage") exclude navigation apps and screen replication such as CarPlay without a separate written agreement. Don't add it back without one.

## How a search works

1. While the user types, the app asks the relay's `GET /v1/business?text=&lat=&lon=` beside the usual autocomplete, with the point rounded to 0.01° (about 1 km). The relay answers from the index in R2. No third party sees the search.
2. When typing pauses for a second, or the user presses Search, and no business came back, the app looks the text up with `/v1/placename` (Geoapify Places, or LocationIQ when Geoapify is busy). App builds up to 7 also repeat the business request with `fallback=1` when fewer than 3 came back; the relay accepts that parameter and ignores it.
3. The app mixes businesses with the address results. Businesses come first unless the text starts with a number; a town named exactly what was typed stays on top. Places more than 80 km away that only share the typed name ("library" matching a "Library" in another state) go below the nearby ones; a distant city, address or landmark that nothing nearby is named after stays on top. Each business row shows its kind, its distance from the phone and its address. The credit "Places: Overture Maps" appears under the results when any came from the index, beside those of Geoapify, LocationIQ and OpenStreetMap, and all of them are on the About screen.
4. Without the `PLACES` binding the relay answers 404, as if the endpoint did not exist, and the app goes on using `/v1/placename` (Geoapify) as before. Apps 0.2.1 and 0.3.0 never call the new endpoint.

Code: `tools/places` (builder), `workers/relay/src/placesFormat.ts` (format), `placesIndex.ts` (reader), `business.ts` (endpoint), `apps/mobile/src/routing/businessSearch.ts` (app).

## Sources and terms

| Source               | Licence and terms                                                                                                                                                                                                                                                                                                                                                                                                                | How it is used                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overture Maps Places | CDLA-Permissive-2.0 for the theme. Records carry their own source licence; in the release sampled (2026-12-16.0): CDLA-Permissive-2.0 (Meta, Microsoft, BrightQuery and others), Apache-2.0 (Foursquare) and CC0-1.0 (AllThePlaces). CDLA-Permissive-2.0 lets us use, change and share the data, including commercially, as long as the licence text comes with any data we share; results shown in an app are not a data share. | Downloaded each month, filtered and packed by our own workflow, kept in our R2 bucket. The job summary lists every dataset and licence found in that release. |

Before launch, the owner should:

- read Overture's attribution page (https://docs.overturemaps.org/attribution/; the workflow saves a copy in its artifact) and check the credits on the About screen and website against it.

## The index

`tools/places` keeps US places with Overture confidence of at least **0.4** that are not marked permanently or temporarily closed (about a third have no status and are kept). In the sample, 0.3 to 0.6 is mostly real small businesses with thin source data, while below 0.4 is mostly home-based or stale listings; 0.4 keeps about 90% of US places. The job summary shows how many each cut-off keeps (0.3, 0.4, 0.5, 0.6, 0.7) so it can be tuned.

Each place keeps its id, name, category and up to 3 alternates, point (5 decimals), street, city, state, ZIP, phone, website (without query string), confidence and source datasets. Names are normalised for matching: lower case, accents folded, `&` and `+` as "and", apostrophes dropped (`Joe's` = `joes`), other punctuation as spaces.

The US is cut into 0.5° cells (about 55 by 45 km). Each cell is one R2 object (`v1/<row>_<col>.srp`, format `SRP1`): a short header and directory, then deflate-compressed blocks of places keyed by the first letters of each word of the name (two letters, split further where a block would hold more than 400 places). A search reads the cells within 25 km of the point; in each, the header (one 64 KB read, cached), then only the blocks for the rarest query word. Results are ranked by name match (0.55), distance with a 3 km half-life (0.35) and confidence (0.1), up to 10, within 40 km.

## Why R2

Measured on a random sample of the 2026-12-16.0 release (187,696 US places, 168,958 kept) and on everything within the New York City cells (1.09 million rows, 884,429 kept):

| Store                       | Size for the sample                                               | Loading the whole US every month                                                                                                                                    | Fits the free plan?                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **R2, one object per cell** | 40.6 MB (about 240 bytes a place); NYC 171 MB, largest cell 91 MB | About 3,000 to 5,000 uploads (Class A operations; free: 1 million a month)                                                                                          | **Yes.** Estimated 5 GB for the US (about 20 million places at 240 bytes) (free: 10 GB-month). The workflow measures the real size.                          |
| D1 (SQLite + FTS5)          | 50.5 MB for the same sample (25% more)                            | At least 2 row writes per place, about 40 million a month. Free: 100,000 a day, so impossible; paid: 50 million a month included, so nearly all of it, every month. | **No.** About 6 GB for the US (300 bytes a place): 12 or more 500 MB databases on Free, which allows 10 and 5 GB in all. On Paid it fits one 10 GB database. |
| Workers KV                  | not built                                                         | One write per cell, but free allows 1,000 writes a day, and dense cells (91 MB) exceed KV's 25 MB value limit; no ranged reads, so every search reads whole values. | **No.**                                                                                                                                                      |

Reads: a cold search makes about 10 R2 reads (Class B; free: 10 million a month), a warm one 3 to 4, since each Worker isolate keeps up to 24 MB of recently read headers and blocks. That covers about 1 to 3 million business searches a month for free; past that, $0.36 per million reads. Storage past 10 GB costs $0.015 per GB-month ($0.0185 from January 2027).

## Speed and recall

Measured with Node on the NYC index (the densest US area), 300 real names, not on Cloudflare's runtime:

| Query                          | CPU p50 | CPU p90 | CPU p99 | R2 reads | Found / in top 3 |
| ------------------------------ | ------- | ------- | ------- | -------- | ---------------- |
| Full name, warm                | 1.6 ms  | 5.7 ms  | 15 ms   | 4.0      | 298 / 298        |
| Full name, cold                | 4.3 ms  | 11 ms   | 43 ms   | 9.9      | 298 / 298        |
| While typing ("joes pi"), warm | 2.2 ms  | 22 ms   | 51 ms   | 3.2      | 275 / 274        |
| First word only, warm          | 2.3 ms  | 19 ms   | 44 ms   | 3.0      | 255 / 242        |

The Workers Free plan allows 10 ms of CPU per request, and 100,000 requests a day for the whole relay; each search while typing now makes two (suggestions and businesses). Most searches fit, but short partial words in the densest cities do not. **Expect to need Workers Paid ($5 a month, 30 s of CPU per request)** once real traffic arrives, unless Cloudflare's runtime turns out faster than Node here (its decompression is native). Check CPU time in the Workers dashboard's metrics (they need no logs) after launch.

## Monthly refresh

Overture publishes a release about once a month. To refresh:

1. Run the **Places index** workflow by hand with **deploy** ticked (leave the release empty for the latest). It builds the whole US and uploads each cell over the previous one under `v1/`.
2. Nothing else: the relay re-reads each cell's header every 10 minutes and checks every block read against the object's etag, so a cell replaced mid-search is read again rather than mixed.

Cells that disappear between releases (none expected) would stay with old data; delete them by hand if one ever does. To move to a new format, build to a new prefix and set `PLACES_PREFIX`.

## Costs

| Item                                   | Free plan                                       | If it grows              |
| -------------------------------------- | ----------------------------------------------- | ------------------------ |
| R2 storage (about 5 GB)                | Free up to 10 GB-month                          | $0.015 per GB-month      |
| R2 uploads (monthly refresh)           | About 5,000 of 1 million free a month           |                          |
| R2 reads (3 to 10 per search)          | 10 million free a month                         | $0.36 per million        |
| Worker CPU                             | 10 ms per request: too little for some searches | Workers Paid, $5 a month |
| GitHub Actions (about an hour a month) | Free for public repositories                    |                          |

## Owner's steps

1. **Cloudflare R2.** In the dashboard, open R2 and enable it (Cloudflare may ask for a payment method even on the free tier), then create the bucket `sightroute-places`, or run `npx wrangler r2 bucket create sightroute-places` from `workers/relay`.
2. **API token.** Make sure the repository secret `CLOUDFLARE_API_TOKEN` can write to R2 (permission "Workers R2 Storage: Edit"; add it to the token if it lacks it).
3. **Build and upload.** Run **Places index** with deploy ticked. Check the job summary: place count, size and the licences found.
4. **Turn it on.** Uncomment the `[[r2_buckets]]` block in `workers/relay/wrangler.toml` and run **Deploy relay**. Search in the app for a business near you.
5. **Watch CPU.** After a few days, check the relay's CPU time in the Workers dashboard. If requests are failing for CPU, move to Workers Paid.

## Not verified

- The workflow's pull of the whole US from Overture's bucket, and its time (it should take 30 to 60 minutes; the first push runs it).
- The US totals: place count (estimated 20 million), size (estimated 5 GB) and the full list of datasets and licences.
- Real R2 and Cloudflare's edge. Tests use Node and a fake bucket; a local `wrangler dev` (workerd with Wrangler's local R2, the NYC cells) answered correctly in 12 to 40 ms per search, but real R2's range and `onlyIf` behaviour, and CPU time on Cloudflare's machines, are not measured.
- That the Cache API's absence on `workers.dev` doesn't matter here: business search does not use it.
