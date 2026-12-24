import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { CodeView, type CodeViewKind } from './CodeView';
import { NOW, session, status, summary, usage } from './fixtures';
import type { Usage } from './useUsage';

function setup(patch: Partial<Usage> = {}, view: CodeViewKind = 'sessions') {
  const onView = vi.fn();
  const onOpenSettings = vi.fn();
  const data = usage(patch);
  const result = render(
    <CodeView
      usage={data}
      view={view}
      onView={onView}
      onOpenSettings={onOpenSettings}
      focusable
      now={NOW}
    />,
  );
  return { data, onView, onOpenSettings, ...result };
}

describe('CodeView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows nothing until it knows whether the reader is on', () => {
    const { container } = setup({ enabled: null });
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('explains what it reads while the reader is off, and offers the switch', async () => {
    const user = userEvent.setup();
    const setEnabled = vi.fn(() => Promise.resolve());
    setup({ enabled: false, status: null, summary: null, sessions: [], setEnabled });
    expect(screen.getByText(/only counts from the log files/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(setEnabled).toHaveBeenCalledWith(true);
  });

  it('shows the rings against the budget: a heads-up from 80%, and a way to set a budget', async () => {
    const user = userEvent.setup();
    const { onOpenSettings } = setup();
    expect(
      screen.getByRole('img', {
        name: '5 hours: 85% of your budget used. 7 days: 2M tokens used, no budget set',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Nearly used.')).toBeInTheDocument();
    expect(screen.getByText('85k of 100k')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set a budget' }));
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it('colours each ring by how much is used: green, yellow, orange, red; none without a budget', () => {
    const { container, unmount } = setup({
      summary: summary({
        fiveHour: { used: 30, budget: 100, freesAt: null },
        sevenDay: { used: 95, budget: 100, freesAt: null },
      }),
    });
    const tones = (root: HTMLElement) =>
      [...root.querySelectorAll('.tick-sweep-round .tick-lit')].map((ring) =>
        ring.getAttribute('data-tone'),
      );
    expect(tones(container)).toEqual(['ok', 'max']);
    unmount();
    const none = setup({
      summary: summary({
        fiveHour: { used: 60, budget: 100, freesAt: null },
        sevenDay: { used: 80, budget: 100, freesAt: null },
      }),
    });
    expect(tones(none.container)).toEqual(['watch', 'high']);
  });

  it('shows the busiest projects as ticks under the rings, and says what one tick is', () => {
    const { unmount } = setup();
    expect(screen.getByRole('list', { name: 'Today by project' })).toHaveTextContent('pewit9k');
    expect(screen.getByText('Tokens today, one tick is 200')).toBeInTheDocument();
    unmount();
    setup({}, 'projects');
    expect(screen.queryByRole('list', { name: 'Today by project' })).toBeNull();
    expect(screen.getByText('Tokens in 7 days, one tick is 200')).toBeInTheDocument();
  });

  it('shows each session with its tokens and marks one that may be waiting', () => {
    const { container } = setup({
      sessions: [session({ state: 'waiting', budgetTokens: 184_000 })],
    });
    expect(screen.getByText('184k')).toBeInTheDocument();
    expect(container.querySelector('li[data-state="waiting"] .text-clay-text')).not.toBeNull();
  });

  it('shows no source tags or filter while every session comes from the usual places of one agent', () => {
    setup({ sessions: [session({ sessionId: 'a' }), session({ sessionId: 'b' })] });
    expect(screen.queryByRole('group', { name: 'Source' })).toBeNull();
  });

  it('tags sessions by where they were found and filters the list by source', async () => {
    const user = userEvent.setup();
    setup({
      sessions: [
        session({ sessionId: 'a', folder: 'site', source: '' }),
        session({ sessionId: 'b', folder: 'api', source: 'APX' }),
        session({ sessionId: 'c', folder: 'tool', provider: 'codex', source: '' }),
      ],
    });
    const chips = screen.getByRole('group', { name: 'Source' });
    expect(
      within(chips)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['All', 'Claude', 'APX', 'Codex']);
    expect(
      within(screen.getByRole('list', { name: 'Sessions' })).getAllByRole('listitem'),
    ).toHaveLength(3);
    await user.click(within(chips).getByRole('button', { name: 'APX' }));
    expect(within(chips).getByRole('button', { name: 'APX' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const list = within(screen.getByRole('list', { name: 'Sessions' }));
    expect(list.getByText('api')).toBeInTheDocument();
    expect(list.queryByText('site')).toBeNull();
    expect(list.queryByText('tool')).toBeNull();
    await user.click(within(chips).getByRole('button', { name: 'All' }));
    expect(
      within(screen.getByRole('list', { name: 'Sessions' })).getAllByRole('listitem'),
    ).toHaveLength(3);
  });

  it("shows Codex's own window with its length, and only that one", async () => {
    const user = userEvent.setup();
    setup({
      summary: summary({
        codexLimits: {
          fiveHour: { usedPercent: 3, resetsAt: NOW + 86_400_000, windowMinutes: 43200 },
          sevenDay: null,
          updatedAt: NOW,
        },
      }),
      sessions: [
        session({ sessionId: 'a' }),
        session({ sessionId: 'b', provider: 'codex', source: '' }),
      ],
    });
    await user.click(
      within(screen.getByRole('group', { name: 'Source' })).getByRole('button', { name: 'Codex' }),
    );
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByText('30 days')).toBeInTheDocument();
    expect(screen.getAllByText('3%').length).toBeGreaterThan(0);
  });

  it('says when Codex has not reported plan limits', async () => {
    const user = userEvent.setup();
    setup({
      sessions: [
        session({ sessionId: 'a' }),
        session({ sessionId: 'b', provider: 'codex', source: '' }),
      ],
    });
    await user.click(
      within(screen.getByRole('group', { name: 'Source' })).getByRole('button', { name: 'Codex' }),
    );
    expect(screen.getByText(/A free plan reports none/)).toBeInTheDocument();
  });

  describe('with more than one account', () => {
    const limits = (percent: number) => ({
      fiveHour: { usedPercent: percent, resetsAt: NOW + 3_600_000, windowMinutes: null },
      sevenDay: { usedPercent: 10, resetsAt: NOW + 86_400_000, windowMinutes: null },
      updatedAt: NOW,
    });
    const two = (view: CodeViewKind = 'sessions') =>
      setup(
        {
          summary: summary({
            limits: limits(25),
            sourceLimits: [
              { source: 'AIF', limits: limits(91) },
              { source: 'IT 2', limits: null },
            ],
          }),
          sessions: [session({ sessionId: 'a' }), session({ sessionId: 'b', source: 'AIF' })],
        },
        view,
      );

    it('shows each source as a chip, with the usual Claude account first', () => {
      two();
      const chips = screen.getByRole('group', { name: 'Source' });
      expect(
        within(chips)
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toEqual(['All', 'Claude', 'AIF', 'IT 2']);
    });

    it('moves the rings to the chosen account and says so when it has not reported', async () => {
      const user = userEvent.setup();
      two();
      expect(screen.getAllByText('25%').length).toBeGreaterThan(0);
      const chips = screen.getByRole('group', { name: 'Source' });
      await user.click(within(chips).getByRole('button', { name: 'AIF' }));
      expect(screen.getAllByText('91%').length).toBeGreaterThan(0);
      expect(screen.queryByRole('list', { name: 'Today by project' })).toBeNull();
      await user.click(within(chips).getByRole('button', { name: 'IT 2' }));
      expect(
        screen.getByText(/IT 2's limits show after its next answer in Claude Code or APX/),
      ).toBeInTheDocument();
      expect(screen.queryAllByRole('img')).toHaveLength(0);
    });

    it('notes that totals cover every source once one account is chosen', async () => {
      const user = userEvent.setup();
      two('today');
      expect(screen.queryByText(/cover every source/)).toBeNull();
      const chips = screen.getByRole('group', { name: 'Source' });
      await user.click(within(chips).getByRole('button', { name: 'AIF' }));
      expect(screen.getByText(/cover every source/)).toBeInTheDocument();
    });
  });

  it('lists the sessions with what each is doing, and nothing to press', () => {
    setup();
    expect(screen.getByText(/finished: your turn, opus/)).toBeInTheDocument();
    expect(screen.getByText(/may be waiting for a yes/)).toBeInTheDocument();
    expect(screen.getAllByText('5 minutes ago')).toHaveLength(2);
    const list = screen.getByRole('list', { name: 'Sessions' });
    expect(list.querySelectorAll('button')).toHaveLength(0);
  });

  it('switches between Sessions, Today and Projects', async () => {
    const user = userEvent.setup();
    const { onView } = setup();
    await user.click(screen.getByRole('button', { name: 'Projects, 7 days' }));
    expect(onView).toHaveBeenCalledWith('projects');
    expect(screen.getByRole('button', { name: 'Sessions' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it("shows today's totals and the busiest models", () => {
    setup({}, 'today');
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('90%')).toBeInTheDocument();
    expect(screen.getByText('1 min')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Models' })).toHaveTextContent('opus');
  });

  it('shows the projects of the week, biggest first', () => {
    setup({}, 'projects');
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('pewit');
    expect(items[1]).toContain('site');
  });

  it('says so when macOS refused a log, and when the first read is running', () => {
    setup({ status: status({ denied: true, reading: true }) });
    expect(screen.getByRole('alert')).toHaveTextContent(/Files and Folders/);
    expect(screen.getByText(/Reading your history for the first time/)).toBeInTheDocument();
  });

  it('has a calm empty state', () => {
    setup({
      status: status({ sessions: 0 }),
      sessions: [],
      summary: summary({ total: { ...summary().total, messages: 0 } }),
    });
    expect(screen.getByText(/No agent sessions found yet/)).toBeInTheDocument();
  });

  it('keeps the buttons out of the tab order while the panel is closed', () => {
    render(
      <CodeView
        usage={usage()}
        view="sessions"
        onView={() => {}}
        onOpenSettings={() => {}}
        focusable={false}
        now={NOW}
      />,
    );
    expect(screen.getByRole('button', { name: 'Sessions' })).toHaveAttribute('tabindex', '-1');
  });

  it('has no accessibility violations', async () => {
    const { container } = setup();
    await expectAccessible(container);
  });

  it('is in Indonesian when asked', async () => {
    await i18n.changeLanguage('id');
    setup();
    expect(screen.getByRole('button', { name: 'Sesi' })).toBeInTheDocument();
    expect(screen.getByText('Hampir habis.')).toBeInTheDocument();
  });

  it("shows the plan's own limits and when they reset, instead of the budget, when Claude Code reports them", () => {
    setup({
      summary: summary({
        limits: {
          fiveHour: {
            usedPercent: 17,
            resetsAt: NOW + (3 * 60 + 59) * 60_000,
            windowMinutes: null,
          },
          sevenDay: { usedPercent: 95, resetsAt: NOW + 2 * 86_400_000, windowMinutes: null },
          updatedAt: NOW,
        },
      }),
    });
    expect(
      screen.getByRole('img', {
        name: /^5 hours: 17% of your plan's limit used, resets in 3 h 59 min\. 7 days/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Resets in 3 h 59 min/)).toBeInTheDocument();
    // The 5 hour share is also the number in the middle of the rings.
    expect(screen.getAllByText('17%')).toHaveLength(2);
    // 95% is the heads-up, with its reset time.
    expect(screen.getByText('Nearly used.').parentElement).toHaveTextContent('Resets in 2 d');
    // At this pace the week does not last until its reset.
    expect(screen.getByText(/it runs out before that/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set a budget' })).toBeNull();
  });

  it('says when the limits were reported, and warns once the report is old', () => {
    const at = (updatedAt: number) =>
      summary({
        limits: {
          fiveHour: { usedPercent: 4, resetsAt: NOW + 3_600_000, windowMinutes: null },
          sevenDay: null,
          updatedAt,
        },
      });
    const { unmount } = setup({ summary: at(NOW - 3 * 60_000) });
    expect(screen.getAllByText('Limits as of 3 minutes ago').length).toBeGreaterThan(0);
    unmount();
    setup({ summary: at(NOW - 2 * 3_600_000) });
    expect(
      screen.getByText('Limits as of 2 hours ago. They catch up after the next answer.'),
    ).toBeInTheDocument();
  });

  it('falls back to the budget for a window Claude Code did not report', () => {
    setup({
      summary: summary({
        limits: {
          fiveHour: { usedPercent: 3, resetsAt: NOW + 60_000, windowMinutes: null },
          sevenDay: null,
          updatedAt: NOW,
        },
      }),
    });
    expect(screen.getAllByText('3%')).toHaveLength(2);
    expect(
      screen.getByRole('img', { name: /7 days: 2M tokens used, no budget set$/ }),
    ).toBeInTheDocument();
  });
});
