# tools/places

Builds Sightroute's business-search index from [Overture Maps Places](https://docs.overturemaps.org/guides/places/) for the relay's `/v1/business` endpoint. Design, numbers and the monthly refresh: [docs/business-search.md](../../docs/business-search.md).

## Steps

1. `scripts/extract.py` (Python, `duckdb==2.0.1`) pulls the US places of a release from Overture's public bucket into gzipped NDJSON, sorted by 0.5° cell. Every US place is written; the builder applies the cut-offs.

   ```sh
   python -I tools/places/scripts/extract.py --release 2026-12-16.0 --out extract.ndjson.gz --stats extract.json
   python -I tools/places/scripts/extract.py --source places.parquet --states "DE NY" --out extract.ndjson.gz
   ```

2. The builder keeps places with confidence of at least 0.4 that are not closed, and writes one object per cell to `<out>/cells/v1/<cell>.srp` plus `<out>/report.json` (counts, sizes, sources, licences). `--d1-every 10` also measures a D1 (SQLite + FTS5) copy of every 10th place, for comparison.

   ```sh
   npm run build -w tools/places -- build --input extract.ndjson.gz --out out --d1-every 10
   npm run build -w tools/places -- summary --dir out --release 2026-12-16.0
   ```

The format (`SRP1`) and the normalisation are shared with the relay: `workers/relay/src/placesFormat.ts`. `tests/roundtrip.test.ts` builds an index and searches it with the relay's own reader.

`.github/workflows/places-index.yml` runs all of this for the whole US (or the states given), writes the summary to the job page and, only when run by hand with deploy ticked, uploads the cells to R2.
