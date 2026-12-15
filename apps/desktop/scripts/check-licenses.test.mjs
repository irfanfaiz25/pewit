import { describe, expect, it } from 'vitest';
import { alternatives, unacceptable } from './check-licenses.mjs';

const pkg = (name) => ({ name });

describe('alternatives', () => {
  it('reads plain, "OR" and parenthesised expressions', () => {
    expect(alternatives('MIT')).toEqual(['MIT']);
    expect(alternatives('Apache-2.0 OR MIT')).toEqual(['Apache-2.0', 'MIT']);
    expect(alternatives('(MPL-2.0 OR Apache-2.0)')).toEqual(['MPL-2.0', 'Apache-2.0']);
  });
});

describe('unacceptable', () => {
  it('passes allowed licenses and a choice that has one allowed side', () => {
    expect(
      unacceptable({
        MIT: [pkg('react')],
        '(MPL-2.0 OR Apache-2.0)': [pkg('dompurify')],
        'GPL-3.0-only OR MIT': [pkg('either')],
      }),
    ).toEqual([]);
  });

  it('names the packages of a license that is not allowed, sorted', () => {
    expect(
      unacceptable({
        MIT: [pkg('ok')],
        'GPL-3.0-only': [pkg('zeta'), pkg('alpha')],
        AGPL: [pkg('beta')],
      }),
    ).toEqual(['alpha (GPL-3.0-only)', 'beta (AGPL)', 'zeta (GPL-3.0-only)']);
  });

  it('needs every part of an "AND"', () => {
    expect(unacceptable({ 'MIT AND GPL-2.0-only': [pkg('mixed')] })).toEqual([
      'mixed (MIT AND GPL-2.0-only)',
    ]);
    expect(unacceptable({ 'MIT AND ISC': [pkg('fine')] })).toEqual([]);
  });

  it('does not accept a license it does not know, or an empty one', () => {
    expect(unacceptable({ UNKNOWN: [pkg('x')] })).toEqual(['x (UNKNOWN)']);
    expect(unacceptable({ '': [pkg('y')] })).toEqual(['y ()']);
  });
});
