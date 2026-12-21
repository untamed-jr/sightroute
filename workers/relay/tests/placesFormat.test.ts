/**
 * The business-search index format shared by the builder (`tools/places`) and the relay: name
 * normalisation, grid cells, bucket keys, the cell-file header and the record lines.
 */

import { describe, expect, it } from 'vitest';
import {
  bucketKeysFor,
  CELL_DEG,
  cellBounds,
  cellId,
  cellsNear,
  decodeRecord,
  encodeRecord,
  compactId,
  expandId,
  formatHeader,
  groupOf,
  joinedLookupKeys,
  lookupKeys,
  normalizeName,
  parseDirectory,
  parseHeader,
  queryTokens,
  shortWebsite,
  type PlaceRecord,
} from '../src/placesFormat';

describe('normalizeName', () => {
  it('lowercases, folds accents and drops punctuation', () => {
    expect(normalizeName('  Café  Olé!! ')).toBe('cafe ole');
    expect(normalizeName('Señor Frog’s')).toBe('senor frogs');
    expect(normalizeName('Rosa-Linda Tacos #2')).toBe('rosa linda tacos 2');
  });

  it("joins apostrophes so Joe's and Joes are the same", () => {
    expect(normalizeName("Joe's Pizza")).toBe('joes pizza');
    expect(normalizeName('Joe’s Pizza')).toBe('joes pizza');
    expect(normalizeName('Joes Pizza')).toBe('joes pizza');
  });

  it('spells & as and', () => {
    expect(normalizeName('Bed Bath & Beyond')).toBe('bed bath and beyond');
    expect(normalizeName('A&W')).toBe('a and w');
  });

  it('keeps letters of other scripts and digits', () => {
    expect(normalizeName('7-Eleven')).toBe('7 eleven');
    expect(normalizeName('劉醫師 2.0')).toBe('劉醫師 2 0');
  });
});

describe('queryTokens', () => {
  it('drops words that say nothing about a name', () => {
    expect(queryTokens('The Home Depot')).toEqual(['home', 'depot']);
    expect(queryTokens('Bed Bath & Beyond')).toEqual(['bed', 'bath', 'beyond']);
  });

  it('keeps a stop word when it is all there is', () => {
    expect(queryTokens('The')).toEqual(['the']);
  });
});

describe('cells', () => {
  it('names the cell a point is in', () => {
    expect(CELL_DEG).toBe(0.5);
    expect(cellId(39.74, -75.55)).toBe(cellId(39.51, -75.99));
    expect(cellId(39.74, -75.55)).not.toBe(cellId(40.01, -75.55));
    const b = cellBounds(cellId(39.74, -75.55));
    expect(b.south).toBeLessThanOrEqual(39.74);
    expect(b.north).toBeGreaterThan(39.74);
    expect(b.west).toBeLessThanOrEqual(-75.55);
    expect(b.east).toBeGreaterThan(-75.55);
  });

  it('lists the cells within a radius, nearest first', () => {
    // Middle of a cell: one cell covers 15 km.
    expect(cellsNear(39.75, -75.25, 15_000)).toEqual([cellId(39.75, -75.25)]);
    // Next to a corner: four cells.
    const corner = cellsNear(40.001, -75.001, 15_000);
    expect(corner).toHaveLength(4);
    expect(corner[0]).toBe(cellId(40.001, -75.001));
  });
});

describe('bucket keys', () => {
  it('indexes each word by its first two letters, without stop words', () => {
    expect(bucketKeysFor('the joes pizza and pasta')).toEqual(['jo', 'pi', 'pa']);
  });

  it('indexes a one-letter word only when nothing else is there', () => {
    expect(bucketKeysFor('a and w')).toEqual(['w_']);
    expect(bucketKeysFor('j crew')).toEqual(['cr']);
  });

  it('goes one letter deeper for each split prefix', () => {
    expect(bucketKeysFor('joes pizza', new Set(['jo']))).toEqual(['joe', 'pi']);
    expect(bucketKeysFor('jo jo shop', new Set(['jo']))).toEqual(['jo_', 'sh']);
    expect(bucketKeysFor('joes pizza', new Set(['jo', 'joe']))).toEqual(['joes', 'pi']);
    expect(bucketKeysFor('joe', new Set(['jo', 'joe']))).toEqual(['joe_']);
  });

  it('finds the keys to read for a query word', () => {
    const dir = new Set(['ab', 'joa', 'joe_', 'joes', 'joey', 'jo_', 'pi']);
    expect(lookupKeys('pizza', dir)).toEqual(['pi']);
    expect(lookupKeys('joes', dir)).toEqual(['joes']);
    expect(lookupKeys('joesph', dir)).toEqual(['joes']);
    expect(lookupKeys('joe', dir)).toEqual(['joe_', 'joes', 'joey']);
    expect(lookupKeys('jo', dir)).toEqual(['jo_', 'joa', 'joe_', 'joes', 'joey']);
    expect(lookupKeys('jox', dir)).toEqual([]);
    expect(lookupKeys('jx', dir)).toEqual([]);
    expect(lookupKeys('w', new Set(['w_', 'wa']))).toEqual(['w_']);
  });

  it('finds the blocks of a first word written together with the next one', () => {
    // "wholefoods" for "Whole Foods": where `whole` is split down to the word itself, the names
    // with the word `whole` are in `whole_`, which the plain lookup does not reach.
    const dir = new Set(['wh', 'whole_', 'wholes', 'st_', 'sta']);
    expect(joinedLookupKeys('wholefoods', dir)).toEqual(['whole_']);
    expect(joinedLookupKeys('stlouis', dir)).toEqual(['st_']);
    // The rest must be long enough to be a word, and a whole-word key is only for a longer query.
    expect(joinedLookupKeys('wholef', dir)).toEqual([]);
    expect(joinedLookupKeys('whole', dir)).toEqual([]);
    expect(joinedLookupKeys('pizza', dir)).toEqual([]);
  });
});

describe('ids and links', () => {
  it('stores an Overture UUID in 23 characters and gives it back', () => {
    const id = '0737420f-366c-4313-bad7-13d66b00cb81';
    expect(compactId(id)).toHaveLength(23);
    expect(expandId(compactId(id))).toBe(id);
    for (const other of [
      'ffffffff-ffff-ffff-ffff-ffffffffffff',
      '00000000-0000-0000-0000-000000000000',
      'fe1e7ad7-ccc8-4411-9340-7dbdbe0371ce',
    ]) {
      expect(expandId(compactId(other))).toBe(other);
    }
    expect(compactId('08f2a1b2c3d4e5f6')).toBe('08f2a1b2c3d4e5f6');
    expect(expandId('08f2a1b2c3d4e5f6')).toBe('08f2a1b2c3d4e5f6');
  });

  it('drops the query string and fragment from a website', () => {
    expect(shortWebsite('https://ex.com/a/?utm=1#x')).toBe('https://ex.com/a');
    expect(shortWebsite('http://ex.com/')).toBe('http://ex.com');
    expect(shortWebsite('ftp://ex.com')).toBe('');
    expect(shortWebsite('not a url')).toBe('');
  });
});

describe('records', () => {
  const record: PlaceRecord = {
    id: '0737420f-366c-4313-bad7-13d66b00cb81',
    name: "Rosa's\tTacos",
    norm: 'rosas tacos',
    lat: 39.745678,
    lon: -75.548765,
    category: 'mexican_restaurant',
    alternates: ['taco_restaurant', 'restaurant'],
    street: '12 Main St',
    city: 'Wilmington',
    state: 'DE',
    postcode: '19801',
    phone: '+13025550100',
    website: 'https://rosas.example',
    confidence: 0.4567,
    sources: ['meta', 'Foursquare'],
  };

  it('round-trips a record through one line, with tabs and newlines made spaces', () => {
    const line = encodeRecord(record);
    expect(line).not.toContain('\n');
    expect(line.split('\t')).toHaveLength(15);
    expect(decodeRecord(line)).toEqual({
      ...record,
      id: compactId(record.id),
      name: "Rosa's Tacos",
      lat: 39.74568,
      lon: -75.54876,
      confidence: 0.46,
    });
  });

  it('keeps empty optional fields empty', () => {
    const bare: PlaceRecord = {
      ...record,
      alternates: [],
      street: '',
      phone: '',
      website: '',
      sources: [],
    };
    expect(decodeRecord(encodeRecord(bare))).toMatchObject({
      alternates: [],
      street: '',
      phone: '',
      website: '',
      sources: [],
    });
  });

  it('refuses a malformed line', () => {
    expect(decodeRecord('only\tthree\tfields')).toBeNull();
    expect(decodeRecord(encodeRecord(record).replace('39.74568', 'x'))).toBeNull();
  });
});

describe('header', () => {
  const enc = (t: string): Uint8Array => new TextEncoder().encode(t);

  it('round-trips the groups and gives each block its offset', () => {
    const header = formatHeader([
      { key: 'ab', bytes: 10, count: 2 },
      { key: 'jo_', bytes: 7, count: 1 },
      { key: 'joe', bytes: 5, count: 3 },
      { key: 'w_', bytes: 4, count: 1 },
    ]);
    const size = enc(header).length;
    expect(header.startsWith(`SRP1\t${size}\n`)).toBe(true);
    const parsed = parseHeader(enc(header + 'tail bytes'));
    if (parsed === null || typeof parsed !== 'object') throw new Error('no header');
    expect(parsed.size).toBe(size);
    expect([...parsed.groups.keys()]).toEqual(['ab', 'jo', 'w_']);

    const jo = parsed.groups.get('jo')!;
    const dir = parseDirectory(enc(header).subarray(jo.offset, jo.offset + jo.bytes), size);
    expect(dir.keys).toEqual(['jo_', 'joe']);
    expect(dir.blocks.get('jo_')).toEqual({ offset: size + 10, bytes: 7, count: 1 });
    expect(dir.blocks.get('joe')).toEqual({ offset: size + 17, bytes: 5, count: 3 });
    expect(groupOf('joes')).toBe('jo');
    expect(groupOf('w')).toBe('w_');
  });

  it('says how many bytes it needs when the group list goes on past the bytes read', () => {
    const header = formatHeader([{ key: 'ab', bytes: 10, count: 2 }]);
    const parsed = parseHeader(enc(header.slice(0, 12)));
    expect(typeof parsed).toBe('number');
    expect(parseHeader(enc('SRP1\t1'))).toBe('partial');
    expect(parseHeader(enc('nope\n\n'))).toBeNull();
  });

  it('writes an empty cell', () => {
    const parsed = parseHeader(enc(formatHeader([])));
    if (parsed === null || typeof parsed !== 'object') throw new Error('no header');
    expect(parsed.groups.size).toBe(0);
  });
});
