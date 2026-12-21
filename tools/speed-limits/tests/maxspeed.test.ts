import { describe, expect, it } from 'vitest';
import { LIMIT_NONE, LIMIT_UNKNOWN, LIMIT_VARIABLE } from '../src/format';
import { parseMaxspeed, readWayLimits } from '../src/maxspeed';

describe('parseMaxspeed', () => {
  it('reads explicit mph', () => {
    expect(parseMaxspeed('35 mph')).toEqual({ limit: 35, form: 'mph', unitAssumed: false });
    expect(parseMaxspeed('35mph').limit).toBe(35);
    expect(parseMaxspeed(' 55 MPH ').limit).toBe(55);
  });

  it('reads a bare number up to 85 as mph, flagged as assumed', () => {
    expect(parseMaxspeed('25')).toEqual({ limit: 25, form: 'bare', unitAssumed: true });
    expect(parseMaxspeed('85')).toEqual({ limit: 85, form: 'bare', unitAssumed: true });
  });

  it('reads a bare number above 85 as km/h', () => {
    expect(parseMaxspeed('100')).toEqual({ limit: 62, form: 'bare_kmh', unitAssumed: true });
  });

  it('converts km/h and knots', () => {
    expect(parseMaxspeed('50 km/h')).toMatchObject({ limit: 31, form: 'kmh' });
    expect(parseMaxspeed('80 kmh').limit).toBe(50);
    expect(parseMaxspeed('10 knots')).toMatchObject({ limit: 12, form: 'knots' });
  });

  it('handles none, signals and variable', () => {
    expect(parseMaxspeed('none')).toMatchObject({ limit: LIMIT_NONE, form: 'none' });
    expect(parseMaxspeed('signals')).toMatchObject({ limit: LIMIT_VARIABLE, form: 'variable' });
    expect(parseMaxspeed('variable')).toMatchObject({ limit: LIMIT_VARIABLE, form: 'variable' });
  });

  it('marks legal-default references as implicit with no number', () => {
    for (const v of ['US:urban', 'US:rural', 'US:CA:urban', 'US:motorway', 'walk']) {
      expect(parseMaxspeed(v)).toMatchObject({ limit: LIMIT_UNKNOWN, form: 'implicit' });
    }
  });

  it('keeps the lowest value of a list or range', () => {
    expect(parseMaxspeed('35;45')).toMatchObject({ limit: 35, form: 'list', unitAssumed: true });
    expect(parseMaxspeed('45 mph;35 mph')).toMatchObject({
      limit: 35,
      form: 'list',
      unitAssumed: false,
    });
    expect(parseMaxspeed('25-35 mph')).toMatchObject({
      limit: 25,
      form: 'list',
      unitAssumed: false,
    });
    expect(parseMaxspeed('none;signals')).toMatchObject({ limit: LIMIT_UNKNOWN, form: 'list' });
  });

  it('rejects junk and out-of-range values', () => {
    for (const v of ['', 'fast', '35 mphh', '0 mph', '500 mph', '-5']) {
      expect(parseMaxspeed(v)).toMatchObject({ limit: LIMIT_UNKNOWN, form: 'invalid' });
    }
  });
});

describe('readWayLimits', () => {
  it('applies maxspeed both ways', () => {
    expect(readWayLimits({ highway: 'primary', maxspeed: '40 mph' })).toMatchObject({
      forward: 40,
      backward: 40,
      oneway: false,
      reverse: false,
      forms: ['mph'],
    });
  });

  it('reads :forward and :backward, falling back to maxspeed', () => {
    expect(
      readWayLimits({
        highway: 'secondary',
        'maxspeed:forward': '45 mph',
        'maxspeed:backward': '35 mph',
      }),
    ).toMatchObject({ forward: 45, backward: 35, forms: ['mph', 'mph'] });
    expect(
      readWayLimits({ highway: 'secondary', maxspeed: '35 mph', 'maxspeed:forward': '45 mph' }),
    ).toMatchObject({ forward: 45, backward: 35 });
    expect(readWayLimits({ highway: 'secondary', 'maxspeed:backward': '30 mph' })).toMatchObject({
      forward: LIMIT_UNKNOWN,
      backward: 30,
    });
  });

  it('treats motorways and roundabouts as oneway and uses the travel direction', () => {
    expect(readWayLimits({ highway: 'motorway', maxspeed: '65 mph' }).oneway).toBe(true);
    expect(readWayLimits({ highway: 'motorway', oneway: 'no', maxspeed: '65 mph' }).oneway).toBe(
      false,
    );
    expect(
      readWayLimits({ highway: 'primary', junction: 'roundabout', maxspeed: '25 mph' }).oneway,
    ).toBe(true);
    expect(
      readWayLimits({
        highway: 'primary',
        oneway: 'yes',
        'maxspeed:forward': '50 mph',
        'maxspeed:backward': '30 mph',
      }),
    ).toMatchObject({ forward: 50, backward: 50 });
  });

  it('reverses oneway=-1 ways so forward is the travel direction', () => {
    expect(
      readWayLimits({ highway: 'primary', oneway: '-1', 'maxspeed:backward': '30 mph' }),
    ).toMatchObject({ forward: 30, backward: 30, oneway: true, reverse: true });
  });

  it('carries the assumed-unit flag', () => {
    expect(readWayLimits({ highway: 'tertiary', maxspeed: '30' }).unitAssumed).toBe(true);
    expect(readWayLimits({ highway: 'tertiary', maxspeed: '30 mph' }).unitAssumed).toBe(false);
  });
});
