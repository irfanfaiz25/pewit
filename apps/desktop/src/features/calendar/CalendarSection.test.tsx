import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { CalendarSection } from './CalendarSection';
import { calendar } from './fixtures';

describe('CalendarSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is off by default, says what it reads and asks only when turned on', async () => {
    const user = userEvent.setup();
    const setEnabled = vi.fn(() => Promise.resolve());
    render(
      <CalendarSection
        calendar={calendar({ state: { enabled: false, access: 'not_determined' }, setEnabled })}
      />,
    );
    const toggle = screen.getByRole('switch', { name: 'Show next meetings' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/never creates, changes or keeps an event/)).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    await user.click(toggle);
    expect(setEnabled).toHaveBeenCalledWith(true);
  });

  it('turns off from the on state', async () => {
    const user = userEvent.setup();
    const setEnabled = vi.fn(() => Promise.resolve());
    render(<CalendarSection calendar={calendar({ setEnabled })} />);
    const toggle = screen.getByRole('switch', { name: 'Show next meetings' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(setEnabled).toHaveBeenCalledWith(false);
  });

  it('tells where to allow it after a refusal, and when it is restricted', () => {
    const { rerender } = render(
      <CalendarSection calendar={calendar({ state: { enabled: false, access: 'denied' } })} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Privacy & Security → Calendars/);
    rerender(
      <CalendarSection calendar={calendar({ state: { enabled: false, access: 'restricted' } })} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/restricted/);
  });

  it('is disabled while unknown or busy, and says when a read failed', () => {
    const { rerender } = render(<CalendarSection calendar={calendar({ state: null })} />);
    expect(screen.getByRole('switch')).toBeDisabled();
    rerender(<CalendarSection calendar={calendar({ busy: true })} />);
    expect(screen.getByRole('switch')).toBeDisabled();
    rerender(<CalendarSection calendar={calendar({ failed: true })} />);
    expect(screen.getByRole('status')).toHaveTextContent(/Could not read the calendar/);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<CalendarSection calendar={calendar()} />);
    await expectAccessible(container);
  });
});
