import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Choice, Popover, usePopoverClose } from './Popover';

function Days({ onPick }: { onPick: (day: string) => void }) {
  const close = usePopoverClose();
  return (
    <>
      {['Today', 'Tomorrow', 'Monday'].map((day) => (
        <Choice
          key={day}
          label={day}
          chosen={day === 'Tomorrow'}
          onSelect={() => {
            onPick(day);
            close();
          }}
        />
      ))}
      <Choice label="Too late" disabled onSelect={() => onPick('late')} />
      <input aria-label="Any day" />
    </>
  );
}

function setup() {
  const onPick = vi.fn();
  render(
    <>
      <Popover label="Add a date" button="Date" className="">
        <Days onPick={onPick} />
      </Popover>
      <button type="button">Elsewhere</button>
    </>,
  );
  return {
    onPick,
    user: userEvent.setup(),
    button: screen.getByRole('button', { name: 'Add a date' }),
  };
}
const choice = (name: string) => screen.getByRole('button', { name });

describe('Popover', () => {
  it('opens on what is chosen; the arrows go around the choices and past what cannot be picked', async () => {
    const { user, button, onPick } = setup();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await user.keyboard('{ArrowDown}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(choice('Tomorrow')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(choice('Monday')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(choice('Today')).toHaveFocus();
    await user.keyboard('{ArrowUp}{Enter}');
    expect(onPick).toHaveBeenCalledWith('Monday');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('keeps Tab inside, in both directions', async () => {
    const { user, button } = setup();
    await user.click(button);
    screen.getByRole('textbox', { name: 'Any day' }).focus();
    await user.tab();
    expect(choice('Today')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('textbox', { name: 'Any day' })).toHaveFocus();
  });

  it('takes Esc for itself, so what is behind it stays', async () => {
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    const { user, button } = setup();
    await user.click(button);
    behind.mockClear();
    await user.keyboard('{Escape}');
    document.removeEventListener('keydown', behind);
    expect(behind).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('closes on a click elsewhere, and leaves the focus where the click put it', async () => {
    const { user, button } = setup();
    await user.click(button);
    fireEvent.pointerDown(choice('Today'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).not.toHaveFocus();
  });
});
