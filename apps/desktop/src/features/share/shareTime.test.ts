import { describe, expect, it } from 'vitest';
import { shareErrorKey } from './shareErrors';
import { endsIn } from './shareTime';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('how long a link has left', () => {
  it('counts whole days, rounded up so it is never early', () => {
    expect(endsIn(7 * DAY, 0)).toEqual({ key: 'endsInDays', count: 7 });
    expect(endsIn(DAY + 1, 0)).toEqual({ key: 'endsInDays', count: 2 });
    expect(endsIn(DAY, 0)).toEqual({ key: 'endsInDays', count: 1 });
  });
  it('switches to hours under a day, then to "soon" in the last hour', () => {
    expect(endsIn(5 * HOUR, 0)).toEqual({ key: 'endsInHours', count: 5 });
    expect(endsIn(HOUR, 0)).toEqual({ key: 'endsSoon' });
  });
  it('says ended at the moment it ends and after', () => {
    expect(endsIn(10, 10)).toEqual({ key: 'ended' });
    expect(endsIn(10, 99)).toEqual({ key: 'ended' });
  });
});

describe('the message of a sharing failure', () => {
  it('uses sharing’s own words for a text over the limit', () => {
    expect(shareErrorKey({ code: 'invalid', field: 'body', reason: 'too_long' })).toBe(
      'share.errors.tooLarge',
    );
  });
  it('maps the network failures to their messages', () => {
    expect(shareErrorKey({ code: 'offline' })).toBe('errors.offline');
    expect(shareErrorKey({ code: 'service' })).toBe('errors.service');
  });
});
