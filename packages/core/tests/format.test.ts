import { describe, expect, it } from 'vitest';
import { formatDistance, formatDuration, spokenDistance } from '../src/format';

describe('formatDistance', () => {
  it('uses feet rounded to 50 below 0.1 mi', () => {
    expect(formatDistance(152.4, 'imperial')).toBe('500 ft');
    expect(formatDistance(100, 'imperial')).toBe('350 ft');
    expect(formatDistance(10, 'imperial')).toBe('50 ft');
    expect(formatDistance(5, 'imperial')).toBe('0 ft');
    expect(formatDistance(0, 'imperial')).toBe('0 ft');
  });

  it('uses miles with one decimal from 0.1 mi', () => {
    expect(formatDistance(482.8, 'imperial')).toBe('0.3 mi');
    expect(formatDistance(1609.344, 'imperial')).toBe('1.0 mi');
    expect(formatDistance(12.4 * 1609.344, 'imperial')).toBe('12 mi');
  });

  it('does not show "10.0 mi" from rounding', () => {
    expect(formatDistance(9.97 * 1609.344, 'imperial')).toBe('10 mi');
  });

  it('uses meters rounded to 10 below 1 km', () => {
    expect(formatDistance(300, 'metric')).toBe('300 m');
    expect(formatDistance(304, 'metric')).toBe('300 m');
    expect(formatDistance(4, 'metric')).toBe('0 m');
  });

  it('rolls 995 m over to kilometers', () => {
    expect(formatDistance(995, 'metric')).toBe('1.0 km');
  });

  it('uses kilometers with one decimal, integers from 10 km', () => {
    expect(formatDistance(1200, 'metric')).toBe('1.2 km');
    expect(formatDistance(9960, 'metric')).toBe('10 km');
    expect(formatDistance(25400, 'metric')).toBe('25 km');
  });

  it('treats invalid input as zero', () => {
    expect(formatDistance(Number.NaN, 'metric')).toBe('0 m');
    expect(formatDistance(-20, 'imperial')).toBe('0 ft');
  });
});

describe('formatDuration', () => {
  it('shows <1 min below a minute', () => {
    expect(formatDuration(0)).toBe('<1 min');
    expect(formatDuration(29)).toBe('<1 min');
    expect(formatDuration(59)).toBe('<1 min');
  });

  it('shows minutes', () => {
    expect(formatDuration(60)).toBe('1 min');
    expect(formatDuration(720)).toBe('12 min');
  });

  it('shows hours and minutes', () => {
    expect(formatDuration(3900)).toBe('1 h 5 min');
    expect(formatDuration(7200)).toBe('2 h');
  });

  it('rolls 59.6 min over to 1 h', () => {
    expect(formatDuration(59.6 * 60)).toBe('1 h');
  });

  it('treats invalid input as zero', () => {
    expect(formatDuration(Number.NaN)).toBe('<1 min');
  });
});

describe('spokenDistance', () => {
  it('speaks feet when close', () => {
    expect(spokenDistance(152.4, 'imperial')).toBe('500 feet');
    expect(spokenDistance(15, 'imperial')).toBe('50 feet');
    expect(spokenDistance(1, 'imperial')).toBe('50 feet');
  });

  it('speaks fractions of a mile', () => {
    expect(spokenDistance(402, 'imperial')).toBe('a quarter mile');
    expect(spokenDistance(500, 'imperial')).toBe('a quarter mile');
    expect(spokenDistance(805, 'imperial')).toBe('half a mile');
    expect(spokenDistance(1207, 'imperial')).toBe('three quarters of a mile');
    expect(spokenDistance(1609, 'imperial')).toBe('1 mile');
  });

  it('speaks miles', () => {
    expect(spokenDistance(2.4 * 1609.344, 'imperial')).toBe('2.5 miles');
    expect(spokenDistance(3 * 1609.344, 'imperial')).toBe('3 miles');
    expect(spokenDistance(14.2 * 1609.344, 'imperial')).toBe('14 miles');
  });

  it('speaks meters and kilometers', () => {
    expect(spokenDistance(300, 'metric')).toBe('300 meters');
    expect(spokenDistance(312, 'metric')).toBe('300 meters');
    expect(spokenDistance(42, 'metric')).toBe('40 meters');
    expect(spokenDistance(2, 'metric')).toBe('10 meters');
    expect(spokenDistance(990, 'metric')).toBe('1 kilometer');
    expect(spokenDistance(1500, 'metric')).toBe('1.5 kilometers');
    expect(spokenDistance(12300, 'metric')).toBe('12 kilometers');
  });
});

describe('spokenDistance in Spanish', () => {
  it('speaks feet, fractions of a mile and miles', () => {
    expect(spokenDistance(152.4, 'imperial', 'es')).toBe('500 pies');
    expect(spokenDistance(400, 'imperial', 'es')).toBe('un cuarto de milla');
    expect(spokenDistance(805, 'imperial', 'es')).toBe('media milla');
    expect(spokenDistance(1207, 'imperial', 'es')).toBe('tres cuartos de milla');
    // Exactly one is said as a word: a Spanish voice may read "1" as "uno".
    expect(spokenDistance(1609, 'imperial', 'es')).toBe('una milla');
    expect(spokenDistance(1500, 'imperial', 'es')).toBe('una milla');
    expect(spokenDistance(4023, 'imperial', 'es')).toBe('2.5 millas');
    expect(spokenDistance(32187, 'imperial', 'es')).toBe('20 millas');
  });
  it('speaks meters and kilometers', () => {
    expect(spokenDistance(300, 'metric', 'es')).toBe('300 metros');
    expect(spokenDistance(1000, 'metric', 'es')).toBe('un kilómetro');
    expect(spokenDistance(990, 'metric', 'es')).toBe('un kilómetro');
    expect(spokenDistance(1200, 'metric', 'es')).toBe('un kilómetro');
    expect(spokenDistance(2500, 'metric', 'es')).toBe('2.5 kilómetros');
  });
  it('keeps the digit for other numbers, and in English', () => {
    expect(spokenDistance(2414, 'imperial', 'es')).toBe('1.5 millas');
    expect(spokenDistance(11265, 'imperial', 'es')).toBe('7 millas');
    expect(spokenDistance(1609, 'imperial', 'en')).toBe('1 mile');
    expect(spokenDistance(1000, 'metric', 'en')).toBe('1 kilometer');
  });
  it('is English by default and for en, with the same numbers', () => {
    for (const m of [30, 152.4, 400, 805, 1609, 4023, 32187]) {
      expect(spokenDistance(m, 'imperial', 'en')).toBe(spokenDistance(m, 'imperial'));
    }
    expect(spokenDistance(300, 'metric')).toBe('300 meters');
  });
});
