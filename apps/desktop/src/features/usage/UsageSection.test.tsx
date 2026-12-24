import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { link, linkView, sources, status, summary, usage } from './fixtures';
import type { ClaudeLink } from './useClaudeLink';
import { UsageSection } from './UsageSection';
import type { Sources } from './useSources';
import type { Usage } from './useUsage';

function setup(
  patch: Partial<Usage> = {},
  linkPatch: Partial<ClaudeLink> = {},
  sourcesPatch: Partial<Sources> = {},
) {
  const data = usage(patch);
  const exact = link(linkPatch);
  const other = sources(sourcesPatch);
  const result = render(<UsageSection usage={data} link={exact} sources={other} />);
  return { data, exact, other, ...result };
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

  it('keeps the switch on show when usage is off but the line is still there', async () => {
    const user = userEvent.setup();
    const set = vi.fn(() => Promise.resolve());
    setup({ enabled: false, status: null }, { set, view: linkView({ state: 'on' }) });
    expect(screen.getByText(/line is still in/)).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Use the limits Claude Code reports' }));
    expect(set).toHaveBeenCalledWith(false);
  });

  it('shows nothing of the limits when usage is off and the line is gone', () => {
    setup({ enabled: false, status: null }, { view: linkView({ state: 'off' }) });
    expect(screen.queryByRole('switch', { name: 'Use the limits Claude Code reports' })).toBeNull();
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

  it('lists the added log folders, renames one when the field is left, and removes one', async () => {
    const user = userEvent.setup();
    const { other } = setup({}, {}, { list: [{ label: 'APX', path: '/Users/me/ai/claude' }] });
    expect(screen.getByText('/Users/me/ai/claude')).toBeInTheDocument();
    const name = screen.getByRole('textbox', { name: 'Name for /Users/me/ai/claude' });
    await user.clear(name);
    await user.type(name, 'Work');
    await user.tab();
    expect(other.rename).toHaveBeenCalledWith(0, 'Work');
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(other.remove).toHaveBeenCalledWith(0);
  });

  it('tells two folders apart by the limits their own account reported', () => {
    setup(
      {
        summary: summary({
          sourceLimits: [
            {
              source: 'AIF',
              limits: {
                fiveHour: { usedPercent: 91.2, resetsAt: 1, windowMinutes: null },
                sevenDay: { usedPercent: 37, resetsAt: 1, windowMinutes: null },
                updatedAt: 1,
              },
            },
          ],
        }),
      },
      {},
      { list: [{ label: 'AIF', path: '/Users/me/ai/claude' }] },
    );
    expect(screen.getByText(/Limits: 5 h 91% · 7 d 37%/)).toBeInTheDocument();
  });

  it('adds a folder and the APX profiles, and says what happens next', async () => {
    const user = userEvent.setup();
    const { other } = setup();
    await user.click(screen.getByRole('button', { name: 'Add folder…' }));
    expect(other.add).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Add APX profiles' }));
    expect(other.addProfiles).toHaveBeenCalled();
    expect(screen.getByText('Changing this list reads all your logs again.')).toBeInTheDocument();
  });

  it('says when no APX profile was found, and when a change was refused', () => {
    setup({}, {}, { noneFound: true, failed: true });
    expect(screen.getByText('No new APX profiles found.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn't save that/);
  });
});
