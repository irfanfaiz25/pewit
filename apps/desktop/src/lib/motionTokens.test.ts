import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MOTION, revealDelayMs, revealTransition } from './motion';

const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');

/** The files of the notch page, read as text (see "Motion" in docs/ISLAND.md). */
const notchSources = import.meta.glob('../app/notch/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const cssVar = (name: string): string => {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens);
  if (!match) throw new Error(`${name} is not in tokens.css`);
  return (match[1] ?? '').trim();
};

describe('motion tokens', () => {
  it('keeps the numbers script uses equal to the tokens', () => {
    expect(cssVar('--motion-content-delay')).toBe(`${MOTION.contentDelayMs}ms`);
    expect(cssVar('--motion-stagger')).toBe(`${MOTION.staggerMs}ms`);
  });

  it('has no single motion longer than 450 ms', () => {
    const motions = [...tokens.matchAll(/--motion-([a-z-]+):\s*(\d+)ms/g)].filter(
      ([, name]) => name !== 'status',
    );
    expect(motions.length).toBeGreaterThan(10);
    for (const [, name, ms] of motions) {
      expect(Number(ms), `--motion-${name}`).toBeLessThanOrEqual(450);
    }
  });

  it('keeps the status glow slow (1.5 to 3 s)', () => {
    const ms = Number(/(\d+)ms/.exec(cssVar('--motion-status'))?.[1]);
    expect(ms).toBeGreaterThanOrEqual(1500);
    expect(ms).toBeLessThanOrEqual(3000);
  });

  it('staggers items and builds transitions from tokens only', () => {
    expect(revealDelayMs()).toBe(80);
    expect(revealDelayMs(2)).toBe(150);
    expect(revealTransition(true, 150)).toContain('var(--motion-reveal-fade) 150ms');
    expect(revealTransition(false)).not.toMatch(/\d+ms/);
  });

  it('has no raw duration or easing in the notch page', () => {
    expect(Object.keys(notchSources).length).toBeGreaterThan(1);
    for (const [file, source] of Object.entries(notchSources)) {
      const code = source
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
        .join('\n');
      expect(code, file).not.toMatch(/\b\d+(\.\d+)?m?s\b(?!\s*:)/);
      expect(code, file).not.toMatch(/cubic-bezier|ease-(in|out|in-out)\b(?!\s*\))/);
    }
  });
});
