import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitBody, MIN_BODY, usePanelHeight } from './usePanelHeight';

describe('fitBody', () => {
  it('is the header plus the content', () => {
    expect(fitBody(220, 40, 440)).toBe(260);
  });

  it('never goes under the floor or over the full height', () => {
    expect(fitBody(10, 40, 440)).toBe(MIN_BODY);
    expect(fitBody(900, 40, 440)).toBe(440);
  });

  it('is the full height until the content has been read', () => {
    expect(fitBody(0, 40, 440)).toBe(440);
    expect(fitBody(Number.NaN, 40, 440)).toBe(440);
  });
});

describe('usePanelHeight', () => {
  let resize: () => void = () => {};
  let natural = 200;
  const seen: number[] = [];

  beforeEach(() => {
    natural = 200;
    seen.length = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get: () => natural,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetHeight');
  });

  function Harness({ fit }: { fit: boolean }) {
    const [measure, body] = usePanelHeight(fit, 40, 440);
    seen.push(body);
    return <div ref={measure} />;
  }

  it('is as high as the content while it fits, and follows it', () => {
    render(<Harness fit />);
    expect(seen.at(-1)).toBe(240);
    natural = 300;
    act(() => resize());
    expect(seen.at(-1)).toBe(340);
  });

  it('keeps the full height for a tab that scrolls', () => {
    render(<Harness fit={false} />);
    expect(seen.at(-1)).toBe(440);
  });
});
