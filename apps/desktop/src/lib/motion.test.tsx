import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, useReducedMotion } from './motion';

function stubMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return matches;
    },
    addEventListener: (_: string, callback: () => void) => listeners.add(callback),
    removeEventListener: (_: string, callback: () => void) => listeners.delete(callback),
  }));
  return (next: boolean) => {
    matches = next;
    listeners.forEach((callback) => callback());
  };
}

describe('reduced motion', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the system setting', () => {
    stubMedia(true);
    expect(prefersReducedMotion()).toBe(true);
  });

  it('is off when the browser cannot tell', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('follows a change while the page is open', () => {
    const set = stubMedia(false);
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    act(() => set(true));
    expect(result.current).toBe(true);
  });
});
