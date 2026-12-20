import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { status, usage } from './fixtures';
import { UsageSection } from './UsageSection';
import type { Usage } from './useUsage';

function setup(patch: Partial<Usage> = {}) {
  const data = usage(patch);
  const result = render(<UsageSection usage={data} />);
  return { data, ...result };
}

describe('UsageSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is off by default and says what it reads and never reads', async () => {
    const user = userEvent.setup();
    const setEnabled = vi.fn(() => Promise.resolve());
    setup({ enabled: false, status: null, summary: null, sessions: [], setEnabled });
    const toggle = screen.getByRole('switch', { name: 'Read agent usage' });
    expect(toggle).not.toBeChecked();
    expect(
      screen.getByText(/never reads or keeps what you or the agent wrote/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Your budget')).toBeNull();
    await user.click(toggle);
    expect(setEnabled).toHaveBeenCalledWith(true);
  });

  it('shows what was read and saves the budget as typed (500k, 1.5M)', async () => {
    const user = userEvent.setup();
    const setBudgets = vi.fn(() => Promise.resolve(true));
    setup({ budgets: { fiveHour: 0, sevenDay: 0 }, setBudgets });
    expect(screen.getByText(/2 sessions from 4 logs/)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Per 5 hours'), '500k');
    await user.type(screen.getByLabelText('Per 7 days'), '1.5M');
    await user.click(save);
    expect(setBudgets).toHaveBeenCalledWith({ fiveHour: 500_000, sevenDay: 1_500_000 });
  });

  it('refuses text that is not a number and keeps Save off', async () => {
    const user = userEvent.setup();
    setup({ budgets: { fiveHour: 0, sevenDay: 0 } });
    await user.type(screen.getByLabelText('Per 5 hours'), 'lots');
    expect(screen.getByLabelText('Per 5 hours')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(/Type a number/);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('asks before deleting what was stored and reading again', async () => {
    const user = userEvent.setup();
    const rescan = vi.fn(() => Promise.resolve());
    setup({ rescan });
    await user.click(screen.getByRole('button', { name: 'Read again…' }));
    expect(rescan).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete and read again' }));
    expect(rescan).toHaveBeenCalledTimes(1);
  });

  it('says so when macOS refused a log', () => {
    setup({ status: status({ denied: true }) });
    expect(screen.getByRole('alert')).toHaveTextContent(/Files and Folders/);
  });

  it('has no accessibility violations', async () => {
    const { container } = setup();
    await expectAccessible(container);
  });
});
