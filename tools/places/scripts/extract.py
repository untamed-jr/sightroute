"""Pulls US places from an Overture Maps Places release into gzipped NDJSON.

Rows are sorted by cell. Runs one DuckDB query. With --source pointing at the
public bucket it needs DuckDB's httpfs extension (installed on first use); with a
local Parquet file it needs no extension at all, which is how local runs use it.
Longitude and latitude come from the `bbox` column (a place is a point, so
xmin/ymin is the point), so the `spatial` extension is never needed.

Every US place is written, whatever its confidence or operating status: the
builder (`src/build.ts`) applies the cut-offs and counts what each one removes,
for the job summary.
"""

from __future__ import annotations

import argparse
import json
import sys
import time

import duckdb

# Overture's public bucket, anonymous access. {release} is e.g. 2026-12-16.0.
S3_SOURCE = (
    "s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*.parquet"
)

# Matches CELL_DEG in workers/relay/src/placesFormat.ts.
CELL_DEG = 0.5

QUERY = """
COPY (
  SELECT
    id,
    names.primary AS name,
    bbox.ymin AS lat,
    bbox.xmin AS lon,
    coalesce(taxonomy.primary, basic_category) AS category,
    coalesce(taxonomy.alternates, []) AS alternates,
    addresses[1].freeform AS street,
    addresses[1].locality AS city,
    addresses[1].region AS region,
    addresses[1].postcode AS postcode,
    phones[1] AS phone,
    websites[1] AS website,
    confidence,
    operating_status,
    list_transform(coalesce(sources, []), lambda s: s.dataset) AS datasets,
    list_transform(coalesce(sources, []), lambda s: s.license) AS licenses
  FROM read_parquet('{source}', hive_partitioning = false)
  WHERE (bbox.xmin < -60 OR bbox.xmin > 170)
    AND bbox.ymin BETWEEN 15 AND 72
    AND addresses[1].country = 'US'
    {state_filter}
  ORDER BY floor((bbox.ymin + 90) / {cell}), floor((bbox.xmin + 180) / {cell})
) TO '{out}' (FORMAT json, COMPRESSION gzip)
"""


def quote(value: str) -> str:
    return value.replace("'", "''")


def build_query(source: str, out: str, states: list[str]) -> str:
    state_filter = ""
    if states:
        codes = ", ".join(f"'US-{quote(s.upper())}'" for s in states)
        state_filter = f"AND upper(addresses[1].region) IN ({codes})"
    return QUERY.format(
        source=quote(source), out=quote(out), state_filter=state_filter, cell=CELL_DEG
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--release", help="Overture release, e.g. 2026-12-16.0")
    group.add_argument("--source", help="Parquet path or glob (local or s3://)")
    parser.add_argument("--out", required=True, help="Output .ndjson.gz")
    parser.add_argument(
        "--states", default="", help="Two-letter codes, space-separated; empty for all"
    )
    parser.add_argument("--stats", help="Write timing JSON here")
    parser.add_argument("--temp", help="Folder for DuckDB to spill the sort to")
    parser.add_argument("--memory", help="DuckDB memory_limit, e.g. 10GB")
    args = parser.parse_args()

    source = args.source or S3_SOURCE.format(release=args.release)
    con = duckdb.connect()
    if args.temp:
        con.execute(f"SET temp_directory = '{quote(args.temp)}'")
    if args.memory:
        con.execute(f"SET memory_limit = '{quote(args.memory)}'")
    if source.startswith("s3://"):
        con.execute("INSTALL httpfs; LOAD httpfs;")
        con.execute("SET s3_region = 'us-west-2'; SET s3_url_style = 'path';")
    started = time.monotonic()
    con.execute(build_query(source, args.out, args.states.split()))
    seconds = round(time.monotonic() - started, 1)
    print(f"extract: {seconds} s", file=sys.stderr)
    if args.stats:
        with open(args.stats, "w", encoding="utf-8") as f:
            json.dump({"source": source, "extractSeconds": seconds}, f)
    return 0


if __name__ == "__main__":
    sys.exit(main())
