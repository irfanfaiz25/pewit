import { fireEvent, render } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useEscapeLayer } from './escapeLayers';

function Layer({ onEscape, enabled = true }: { onEscape: () => void; enabled?: boolean }) {
  useEscapeLayer(onEscape, enabled);
  return null;
}

/** Stands in for a panel that hides on Esc from `window`. */
function Panel({ onHide }: { onHide: () => void }) {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onHide();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [onHide]);
  return null;
}

describe('useEscapeLayer', () => {
  it('takes Esc from the panel even when nothing has the focus', () => {
    const hide = vi.fn();
    const close = vi.fn();
    render(
      <>
        <Panel onHide={hide} />
        <Layer onEscape={close} />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
    expect(hide).not.toHaveBeenCalled();
  });

  it('gives Esc to the newest layer only, and lets the panel have it when none is open', () => {
    const hide = vi.fn();
    const outer = vi.fn();
    const inner = vi.fn();
    const { rerender } = render(
      <>
        <Panel onHide={hide} />
        <Layer onEscape={outer} />
        <Layer onEscape={inner} />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(inner).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();

    rerender(
      <>
        <Panel onHide={hide} />
        <Layer onEscape={outer} enabled={false} />
        <Layer onEscape={inner} enabled={false} />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(hide).toHaveBeenCalledOnce();
  });

  it('leaves a key that a control already handled alone', () => {
    const close = vi.fn();
    render(<Layer onEscape={close} />);
    const input = document.createElement('input');
    document.body.append(input);
    input.addEventListener('keydown', (event) => event.stopPropagation());
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    input.remove();
  });
});
