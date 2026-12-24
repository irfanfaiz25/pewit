import { describe, expect, it } from 'vitest';
import { plainLine } from './plainText';

describe('plainLine', () => {
  it('takes the marks off and keeps the words', () => {
    expect(plainLine('## **Deploy** _notes_')).toBe('Deploy notes');
    expect(plainLine('- [ ] call `vendor` at ~~9~~ 10')).toBe('call vendor at 9 10');
    expect(plainLine('see [the doc](https://example.com/a_b)')).toBe('see the doc');
    expect(plainLine('> __quoted__')).toBe('quoted');
  });

  it('drops a mark that lost its partner', () => {
    expect(plainLine('**broken')).toBe('broken');
    expect(plainLine('**')).toBe('');
  });

  it('leaves ordinary text alone', () => {
    expect(plainLine('2 * 3 = 6')).toBe('2 * 3 = 6');
    expect(plainLine('the __init__ file, some_snake_case')).toBe('the init file, some_snake_case');
    expect(plainLine('https://example.com/a_b_c')).toBe('https://example.com/a_b_c');
  });
});
