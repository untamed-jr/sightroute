import { describe, expect, it } from 'vitest';
import { ByteReader, ByteWriter, unzigzag, zigzag } from '../src/varint';

describe('zigzag', () => {
  it('maps small signed numbers to small unsigned ones', () => {
    expect([0, -1, 1, -2, 2].map(zigzag)).toEqual([0, 1, 2, 3, 4]);
  });

  it('round-trips across the coordinate range', () => {
    for (const n of [0, 1, -1, 63, -64, 64, 12345, -12345, 18_000_000, -18_000_000, 2 ** 31 - 1]) {
      expect(unzigzag(zigzag(n))).toBe(n);
    }
  });
});

describe('varints', () => {
  it('writes 0..127 in one byte and 128 in two', () => {
    const w = new ByteWriter();
    w.uvarint(0);
    w.uvarint(127);
    w.uvarint(128);
    expect([...w.toBytes()]).toEqual([0x00, 0x7f, 0x80, 0x01]);
  });

  it('round-trips unsigned and signed values', () => {
    const unsigned = [0, 1, 127, 128, 300, 16383, 16384, 2 ** 32 - 1, 2 ** 40];
    const signed = [0, -1, 1, -64, 64, -5000, 5000, -36_000_000, 36_000_000];
    const w = new ByteWriter();
    unsigned.forEach((v) => w.uvarint(v));
    signed.forEach((v) => w.svarint(v));
    w.u8(0xab);
    const r = new ByteReader(w.toBytes());
    expect(unsigned.map(() => r.uvarint())).toEqual(unsigned);
    expect(signed.map(() => r.svarint())).toEqual(signed);
    expect(r.u8()).toBe(0xab);
    expect(() => r.u8()).toThrow(RangeError);
  });

  it('grows its buffer past the initial size', () => {
    const w = new ByteWriter();
    for (let i = 0; i < 5000; i++) w.uvarint(300);
    expect(w.length).toBe(10000);
  });

  it('rejects negative or fractional unsigned values', () => {
    expect(() => new ByteWriter().uvarint(-1)).toThrow(RangeError);
    expect(() => new ByteWriter().uvarint(1.5)).toThrow(RangeError);
  });
});
