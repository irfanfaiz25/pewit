import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IconButton } from './IconButton';
import { KeyHint } from './KeyHint';
import { SegmentedControl } from './SegmentedControl';
import { Switch } from './Switch';

describe('IconButton', () => {
  it('is named by its label and uses it as the tooltip', () => {
    render(<IconButton icon="search" label="Search" onClick={() => {}} />);
    const button = screen.getByRole('button', { name: 'Search' });
    expect(button).toHaveAttribute('title', 'Search');
    expect(button).not.toHaveAttribute('aria-pressed');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('can have a shorter tooltip than its label', () => {
    render(<IconButton icon="close" label="Delete Buy milk" tip="Delete" />);
    expect(screen.getByRole('button', { name: 'Delete Buy milk' })).toHaveAttribute(
      'title',
      'Delete',
    );
  });

  it('reports a toggle state and fills the icon while it is on', () => {
    const { rerender } = render(<IconButton icon="pin" label="Pin" pressed={false} />);
    expect(screen.getByRole('button', { name: 'Pin' })).toHaveAttribute('aria-pressed', 'false');
    rerender(<IconButton icon="pin" label="Pin" pressed />);
    const button = screen.getByRole('button', { name: 'Pin' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button.querySelector('svg')).toHaveAttribute('fill', 'currentColor');
  });

  it('passes native attributes through and calls onClick', async () => {
    const onClick = vi.fn();
    render(<IconButton icon="scan" label="Scan" tabIndex={-1} onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Scan' });
    expect(button).toHaveAttribute('tabindex', '-1');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('SegmentedControl', () => {
  it('shows the value as pressed and reports a change', async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        label="Theme"
        options={['light', 'dark'] as const}
        value="light"
        onChange={onChange}
        renderOption={(option) => option}
      />,
    );
    expect(screen.getByRole('group', { name: 'Theme' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'light' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
  });
});

describe('Switch', () => {
  it('toggles with the mouse and with the keyboard', async () => {
    const onChange = vi.fn();
    render(<Switch label="Open at login" checked={false} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Open at login' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(true);
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('does nothing while disabled', async () => {
    const onChange = vi.fn();
    render(<Switch label="x" checked disabled onChange={onChange} />);
    await userEvent.click(screen.getByRole('switch', { name: 'x' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('KeyHint', () => {
  it('renders the key as a kbd element', () => {
    render(<KeyHint>⌘1</KeyHint>);
    expect(screen.getByText('⌘1').tagName).toBe('KBD');
  });
});
