/**
 * Measures the alternative the index was chosen over: the same places in one SQLite database
 * with an FTS5 name index, the way they would sit in Cloudflare D1. Fills it with every nth place
 * and scales the file size up, so the whole US fits in a CI run.
 */

import { rmSync, statSync } from 'node:fs';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { PlaceRecord } from '../../../workers/relay/src/placesFormat';

export interface D1Result {
  sampleEvery: number;
  sampledRows: number;
  sampleBytes: number;
  estimatedBytes: number;
  /**
   * D1 counts a row written for the table and one for each index, so a load writes at least
   * this many rows (FTS5's own shadow-table rows come on top).
   */
  rowsWrittenAtLeast: number;
}

const SCHEMA = `
CREATE TABLE places (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
  cell TEXT NOT NULL, category TEXT, street TEXT, city TEXT, state TEXT, postcode TEXT,
  phone TEXT, website TEXT, confidence REAL, sources TEXT
);
CREATE INDEX places_cell ON places (cell);
CREATE VIRTUAL TABLE places_fts USING fts5 (norm, content = '', prefix = '2 3');
`;

export class D1Estimate {
  private readonly db: DatabaseSync;
  private readonly insert: StatementSync;
  private readonly insertFts: StatementSync;
  private seen = 0;
  private sampled = 0;

  constructor(
    private readonly path: string,
    readonly every = 10,
  ) {
    rmSync(path, { force: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;');
    this.db.exec(SCHEMA);
    this.db.exec('BEGIN');
    this.insert = this.db.prepare(
      'INSERT INTO places VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    this.insertFts = this.db.prepare('INSERT INTO places_fts (rowid, norm) VALUES (?, ?)');
  }

  add(r: PlaceRecord, cell: string): void {
    this.seen++;
    if ((this.seen - 1) % this.every !== 0) return;
    this.sampled++;
    const info = this.insert.run(
      r.id,
      r.name,
      r.lat,
      r.lon,
      cell,
      r.category,
      r.street,
      r.city,
      r.state,
      r.postcode,
      r.phone,
      r.website,
      r.confidence,
      r.sources.join(','),
    );
    this.insertFts.run(info.lastInsertRowid, r.norm);
  }

  finish(): D1Result {
    this.db.exec('COMMIT');
    this.db.exec("INSERT INTO places_fts (places_fts) VALUES ('optimize')");
    this.db.exec('VACUUM');
    this.db.close();
    const sampleBytes = statSync(this.path).size;
    return {
      sampleEvery: this.every,
      sampledRows: this.sampled,
      sampleBytes,
      estimatedBytes: sampleBytes * this.every,
      rowsWrittenAtLeast: this.seen * 2,
    };
  }
}
