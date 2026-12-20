import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { NowList, NowRow } from '@/lib/ipc/now';
import { expectAccessible } from '@/test/a11y';
import { HomeView } from './HomeView';
import type { Now } from './useNow';

const row = (patch: Partial<NowRow>): NowRow => ({
  kind: 'overdue',
  id: 'x',
  title: 'Call the vendor',
  spaceId: 'work',
  date: '2026-12-18',
  time: null,
  agent: null,
  ...patch,
});

function setup(
  list: NowList,
  extra: Partial<Now> = {},
  opts: {
    bird?: boolean;
    focusable?: boolean;
    elapsedMs?: (row: NowRow) => number | null;
  } = {},
) {
  const reload = vi.fn();
  const api = {
    todosSetDone: vi.fn(() => Promise.resolve({} as never)),
    todosPostpone: vi.fn(() => Promise.resolve({} as never)),
    remindersDone: vi.fn(() => Promise.resolve(null)),
  };
  const onOpenTodos = vi.fn();
  const onOpenAgents = vi.fn();
  const now: Now = { list, loading: false, failed: false, reload, ...extra };
  const view = render(
    <HomeView
      now={now}
      api={api}
      focusable={opts.focusable ?? true}
      bird={opts.bird}
      elapsedMs={opts.elapsedMs}
      onOpenTodos={onOpenTodos}
      onOpenAgents={onOpenAgents}
    />,
  );
  return { api, reload, onOpenTodos, onOpenAgents, ...view };
}

describe('HomeView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows what an agent is doing, with no button (a read-only surface)', () => {
    setup({
      rows: [
        row({ kind: 'agent_waiting', id: 'a', title: 'pewit', agent: 'claude' }),
        row({ kind: 'agent_done', id: 'b', title: 'site', agent: 'codex' }),
        row({ kind: 'agent_working', id: 'c', title: 'api', agent: 'claude' }),
      ],
      more: 0,
      urgent: 1,
    });
    expect(screen.getByText('Claude may be waiting for a yes')).toBeInTheDocument();
    expect(screen.getByText('Codex finished: your turn')).toBeInTheDocument();
    expect(screen.getByText('Claude is working')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives the lead agent a banner with the lapwing, and keeps the others as short rows', () => {
    const { container } = setup(
      {
        rows: [
          row({ kind: 'agent_done', id: 'b', title: 'site', agent: 'codex' }),
          row({ kind: 'agent_working', id: 'c', title: 'api', agent: 'claude' }),
        ],
        more: 0,
        urgent: 0,
      },
      {},
      { bird: true },
    );
    const hero = container.querySelector('.home-hero');
    expect(hero).toHaveAttribute('data-tone', 'work');
    expect(hero).toHaveTextContent('apiClaude is working');
    // The bird pecks while it works, and a line runs along the bottom.
    const bird = hero?.querySelector('.lapwing');
    expect(bird).toHaveAttribute('data-loop', 'peck');
    expect(hero?.querySelector('.home-line')).not.toBeNull();
    // The finished one is a short row below, with a status dot and no line.
    const rowsList = screen.getByRole('list');
    expect(rowsList).toHaveTextContent('siteCodex finished: your turn');
    expect(rowsList.querySelector('.home-dot')).toHaveAttribute('data-kind', 'agent_done');
    // Each agent shows its own mark: Codex's on its row, Claude's in the banner.
    expect(rowsList.querySelector('svg[data-agent="codex"]')).not.toBeNull();
    expect(hero?.querySelector('svg[data-agent="claude"]')).not.toBeNull();
    expect(rowsList.querySelector('.home-line')).toBeNull();
  });

  it('shows a plain mark instead of the bird while the lapwing is off, and holds still while closed', () => {
    const off = setup({
      rows: [row({ kind: 'agent_waiting', id: 'a', title: 'pewit', agent: 'claude' })],
      more: 0,
      urgent: 1,
    });
    expect(off.container.querySelector('.lapwing')).toBeNull();
    expect(off.container.querySelector('.home-hero')).toHaveAttribute('data-tone', 'attention');
    off.unmount();
    const closed = setup(
      {
        rows: [row({ kind: 'agent_working', id: 'a', title: 'pewit', agent: 'claude' })],
        more: 0,
        urgent: 0,
      },
      {},
      { bird: true, focusable: false },
    );
    // Closed: the pose without motion, and no running line.
    expect(closed.container.querySelector('.lapwing')).toHaveAttribute('data-still', 'true');
    expect(closed.container.querySelector('.home-line')).toBeNull();
  });

  it('puts a request in the banner with its Review button', async () => {
    const user = userEvent.setup();
    const { container, onOpenAgents } = setup({
      rows: [
        row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' }),
        row({ kind: 'approval', id: 'a1', title: 'Plan', agent: 'APX' }),
      ],
      more: 0,
      urgent: 1,
    });
    expect(container.querySelector('.home-hero')).toHaveTextContent(
      'PlanAPX is waiting for your answer',
    );
    expect(container.querySelector('.home-hero')).toHaveAttribute('data-tone', 'attention');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(onOpenAgents).toHaveBeenCalled();
  });

  it('shows how long the lead agent has worked, when its start is known', () => {
    const working = row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' });
    const known = setup({ rows: [working], more: 0, urgent: 0 }, {}, { elapsedMs: () => 134_000 });
    expect(known.container.querySelector('.home-hero')).toHaveTextContent('2 min 14 s');
    expect(known.container.querySelector('.home-hero')).toHaveTextContent('running');
    known.unmount();
    const unknown = setup({ rows: [working], more: 0, urgent: 0 }, {}, { elapsedMs: () => null });
    expect(unknown.container.querySelector('.home-hero')).not.toHaveTextContent('running');
  });

  it('keeps names and roles with a banner, short rows and a clock', async () => {
    const { container } = setup(
      {
        rows: [
          row({ kind: 'approval', id: 'a1', title: 'Plan', agent: 'codex' }),
          row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' }),
          row({ kind: 'agent_done', id: 'd', title: 'site', agent: 'AIF (pro)' }),
          row({}),
        ],
        more: 2,
        urgent: 1,
      },
      {},
      { bird: true, elapsedMs: () => 61_000 },
    );
    await expectAccessible(container);
    // The banner's art is decorative: only its words and its button are heard.
    expect(container.querySelector('.home-orb')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('button', { name: 'Review' })).toBeInTheDocument();
  });

  it('keeps the list short with many agents, and says how many are not shown', () => {
    const { container } = setup({
      rows: [
        row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' }),
        ...['a', 'b', 'c', 'd', 'e'].map((id) =>
          row({ kind: 'agent_done', id, title: `site-${id}`, agent: 'codex' }),
        ),
      ],
      more: 0,
      urgent: 0,
    });
    // The banner and three short rows; two agents are only counted, so the cards below are never pushed out.
    expect(container.querySelectorAll('.home-hero')).toHaveLength(1);
    expect(screen.getByRole('list').querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByText('+2 agents')).toBeInTheDocument();
    // Only the part above the cards scrolls.
    expect(container.querySelector('.home-scroll')).not.toBeNull();
  });

  it('names the APX profile an agent runs in', () => {
    setup({
      rows: [row({ kind: 'agent_working', id: 'a', title: 'pewit', agent: 'AIF (pro)' })],
      more: 0,
      urgent: 0,
    });
    expect(screen.getByText('AIF (pro) is working')).toBeInTheDocument();
  });

  it('says calmly that nothing needs the person', () => {
    setup({ rows: [], more: 0, urgent: 0 });
    expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows nothing while the first read is on its way', () => {
    const { container } = setup({ rows: [], more: 0, urgent: 0 }, { loading: true });
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Nothing needs you right now.')).toBeNull();
  });

  it('completes or postpones a todo, then reads the list again', async () => {
    const user = userEvent.setup();
    const { api, reload } = setup({ rows: [row({})], more: 0, urgent: 0 });
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to tomorrow: Call the vendor' }));
    expect(api.todosPostpone).toHaveBeenCalledWith('x', 'tomorrow');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'Mark done: Call the vendor' }));
    expect(api.todosSetDone).toHaveBeenCalledWith('x', true);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it('finishes a reminder and shows its time', async () => {
    const user = userEvent.setup();
    const { api } = setup({
      rows: [row({ kind: 'reminder', id: 'r1', title: 'Stand-up', time: '09:30' })],
      more: 0,
      urgent: 0,
    });
    expect(screen.getByText(/At 9:30/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark done: Stand-up' }));
    expect(api.remindersDone).toHaveBeenCalledWith('r1');
  });

  it('sends a request from an agent to Settings, and says who asks', async () => {
    const user = userEvent.setup();
    const { onOpenAgents } = setup({
      rows: [row({ kind: 'approval', id: 'a1', title: 'Plan', agent: 'APX' })],
      more: 0,
      urgent: 0,
    });
    expect(screen.getByText('APX is waiting for your answer')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(onOpenAgents).toHaveBeenCalled();
  });

  it('offers "more" when the list was cut, and still reloads when an action fails', async () => {
    const user = userEvent.setup();
    const { onOpenTodos, api, reload } = setup({ rows: [row({})], more: 3, urgent: 0 });
    api.todosSetDone.mockRejectedValueOnce(new Error('no') as never);
    await user.click(screen.getByRole('button', { name: '3 more' }));
    expect(onOpenTodos).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Mark done: Call the vendor' }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('keeps names and roles, in English and Indonesian', async () => {
    const { container } = setup({ rows: [row({})], more: 1, urgent: 0 });
    await expectAccessible(container);
    await i18n.changeLanguage('id');
    expect(await screen.findByText('Sekarang')).toBeInTheDocument();
  });
});
