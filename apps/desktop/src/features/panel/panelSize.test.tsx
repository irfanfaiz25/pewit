import { act, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MEDIUM_FROM,
  PanelSizeContext,
  WIDE_FROM,
  sizeFor,
  useMeasuredPanelSize,
  usePanelSize,
} from './panelSize';

describe('sizeFor', () => {
  it('has three sizes with the edges where they are documented', () => {
    expect(sizeFor(WIDE_FROM)).toBe('wide');
    expect(sizeFor(WIDE_FROM - 1)).toBe('medium');
    expect(sizeFor(MEDIUM_FROM)).toBe('medium');
    expect(sizeFor(MEDIUM_FROM - 1)).toBe('narrow');
    expect(sizeFor(300)).toBe('narrow');
    expect(sizeFor(900)).toBe('wide');
  });

  it('does not fold anything away while the width is not known yet', () => {
    expect(sizeFor(0)).toBe('wide');
    expect(sizeFor(-5)).toBe('wide');
  });
});

describe('usePanelSize', () => {
  it('is wide where no panel says otherwise (the notch)', () => {
    const { result } = renderHook(() => usePanelSize());
    expect(result.current).toBe('wide');
  });

  it('reads the size a panel provides', () => {
    function Show() {
      return <p>{usePanelSize()}</p>;
    }
    render(
      <PanelSizeContext.Provider value="narrow">
        <Show />
      </PanelSizeContext.Provider>,
    );
    expect(screen.getByText('narrow')).toBeInTheDocument();
  });
});

describe('useMeasuredPanelSize', () => {
  let width = 500;
  let notify: (width: number) => void = () => {};
  let disconnected = false;

  beforeEach(() => {
    disconnected = false;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          notify = (next) =>
            callback([{ contentRect: { width: next } } as ResizeObserverEntry], this as never);
        }
        observe() {}
        disconnect() {
          disconnected = true;
        }
      },
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ width }) as DOMRect,
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function Probe() {
    const [element, setElement] = useState<HTMLDivElement | null>(null);
    const size = useMeasuredPanelSize(element);
    return (
      <div ref={setElement}>
        <p>{size}</p>
      </div>
    );
  }

  it('starts with the size of the element as it is, with no flash of the wrong layout', () => {
    width = 380;
    render(<Probe />);
    expect(screen.getByText('medium')).toBeInTheDocument();
  });

  it('follows the element as the window is resized', () => {
    width = 520;
    render(<Probe />);
    expect(screen.getByText('wide')).toBeInTheDocument();
    act(() => notify(360));
    expect(screen.getByText('medium')).toBeInTheDocument();
    act(() => notify(320));
    expect(screen.getByText('narrow')).toBeInTheDocument();
    act(() => notify(700));
    expect(screen.getByText('wide')).toBeInTheDocument();
  });

  it('stops watching when the panel goes away', () => {
    width = 400;
    const { unmount } = render(<Probe />);
    unmount();
    expect(disconnected).toBe(true);
  });
});
