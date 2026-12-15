import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useEscape } from './useEscape';

function Box({ onEscape, enabled = true }: { onEscape: () => void; enabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEscape(ref, onEscape, enabled);
  return (
    <div ref={ref}>
      <button type="button">inside</button>
    </div>
  );
}

describe('useEscape', () => {
  it('calls the handler for Escape inside the element and stops the key there', async () => {
    const onEscape = vi.fn();
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    render(<Box onEscape={onEscape} />);
    screen.getByRole('button', { name: 'inside' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(onEscape).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outer);
  });

  it('ignores other keys and does nothing when disabled', async () => {
    const onEscape = vi.fn();
    const { rerender } = render(<Box onEscape={onEscape} />);
    screen.getByRole('button', { name: 'inside' }).focus();
    await userEvent.keyboard('a');
    expect(onEscape).not.toHaveBeenCalled();
    rerender(<Box onEscape={onEscape} enabled={false} />);
    await userEvent.keyboard('{Escape}');
    expect(onEscape).not.toHaveBeenCalled();
  });
});
