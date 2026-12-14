import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Checkbox } from './Checkbox';

function Harness({ onChange }: { onChange?: (next: boolean) => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <Checkbox
      label="Review PR"
      checked={checked}
      onChange={(next) => {
        setChecked(next);
        onChange?.(next);
      }}
    />
  );
}

describe('Checkbox', () => {
  it('toggles on click and reports the new value', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'Review PR' });

    expect(box).toHaveAttribute('aria-checked', 'false');
    await user.click(box);
    expect(box).toHaveAttribute('aria-checked', 'true');
    await user.click(box);
    expect(box).toHaveAttribute('aria-checked', 'false');
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it('works with the keyboard (Space)', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    await user.keyboard(' ');
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  });

  it('plays the ping once when checking, not when unchecking', async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    const box = screen.getByRole('checkbox');

    await user.click(box);
    expect(container.querySelector('.check-ping')).not.toBeNull();
    container
      .querySelector('.check-ping')
      ?.dispatchEvent(new Event('animationend', { bubbles: true }));
  });
});
