import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { link, linkView, status, usage } from './fixtures';
import type { ClaudeLink } from './useClaudeLink';
import { UsageSection } from './UsageSection';
import type { Usage } from './useUsage';

function setup(patch: Partial<Usage> = {}, linkPatch: Partial<ClaudeLink> = {}) {
  const data = usage(patch);
  const exact = link(linkPatch);
  const result = render(<UsageSection usage={data} link={exact} />);
  return { data, exact, ...result };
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

  it('shows the exact line and the backup before anything is written, and writes only on Add', async () => {
    const user = userEvent.setup();
    const set = vi.fn(() => Promise.resolve());
    setup({}, { set });
    await user.click(screen.getByRole('switch', { name: 'Use the limits Claude Code reports' }));
    expect(set).not.toHaveBeenCalled();
    expect(
      screen.getByText(/add this one line to ~\/\.claude\/settings\.json/),
    ).toBeInTheDocument();
    expect(screen.getByText(/statusline --out/)).toBeInTheDocument();
    expect(screen.getByText(/settings\.json\.pewit-backup/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add the line' }));
    expect(set).toHaveBeenCalledWith(true);
  });

  it('cancelling the confirmation writes nothing', async () => {
    const user = userEvent.setup();
    const set = vi.fn(() => Promise.resolve());
    setup({}, { set });
    await user.click(screen.getByRole('switch', { name: 'Use the limits Claude Code reports' }));
    await user.click(screen.getAllByRole('button', { name: 'Cancel' })[0] as HTMLElement);
    expect(set).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Add the line' })).toBeNull();
  });

  it('turns it off at once, with no confirmation', async () => {
    const user = userEvent.setup();
    const set = vi.fn(() => Promise.resolve());
    setup({}, { set, view: linkView({ state: 'on' }) });
    const toggle = screen.getByRole('switch', { name: 'Use the limits Claude Code reports' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(set).toHaveBeenCalledWith(false);
  });

  it('leaves a status line of their own alone, and says why the switch is off', () => {
    setup({}, { view: linkView({ state: 'other' }) });
    expect(
      screen.getByRole('switch', { name: 'Use the limits Claude Code reports' }),
    ).toBeDisabled();
    expect(screen.getByText(/already have a status line/)).toBeInTheDocument();
  });

  it('tells them to remove the line by hand when it was edited', () => {
    setup({}, { view: linkView({ state: 'on' }), stuck: true });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /delete the "statusLine" entry in ~\/\.claude\/settings\.json/,
    );
  });
});
