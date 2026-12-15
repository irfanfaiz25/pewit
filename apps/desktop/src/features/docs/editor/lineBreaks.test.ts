import { describe, expect, it } from 'vitest';
import { detectLineSeparator } from './lineBreaks';

describe('detectLineSeparator', () => {
  it('finds Windows and old Mac line breaks', () => {
    expect(detectLineSeparator('a\r\nb')).toBe('\r\n');
    expect(detectLineSeparator('a\r\nb\nc')).toBe('\r\n');
    expect(detectLineSeparator('a\rb\rc')).toBe('\r');
  });

  it('says nothing for the usual line break, no line break, and empty text', () => {
    expect(detectLineSeparator('a\nb')).toBeUndefined();
    expect(detectLineSeparator('one line')).toBeUndefined();
    expect(detectLineSeparator('')).toBeUndefined();
    expect(detectLineSeparator('a\rb\nc')).toBeUndefined();
  });
});
