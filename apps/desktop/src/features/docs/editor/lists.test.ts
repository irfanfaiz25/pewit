import { describe, expect, it } from 'vitest';
import { renumber } from './lists';

const counted = (text: string, from: number, to = from) => {
  const lines = text.split('\n');
  renumber(lines, from, to);
  return lines.join('\n');
};

describe('counting the items of a list again', () => {
  it('leaves code between fences alone, whatever it looks like', () => {
    const code = '   ```\n   5. foo\n   7. bar\n   ```';
    expect(counted(`1. a\n${code}\n1. b`, 5)).toBe(`1. a\n${code}\n2. b`);
    expect(counted('1. ```\n   5. foo\n   ```\n1. b', 3)).toBe('1. ```\n   5. foo\n   ```\n2. b');
  });

  it('keeps the number a list inside it starts with, unless that list is new', () => {
    expect(counted('1. a\n   3. x\n   4. y\n1. b', 3)).toBe('1. a\n   3. x\n   4. y\n2. b');
    expect(counted('1. a\n   2. b\n3. c', 1)).toBe('1. a\n   1. b\n2. c');
  });
});
