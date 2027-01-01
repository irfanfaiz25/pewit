import type { ComponentProps } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeUsage } from '@/features/usage/homeUsage';
import i18n from '@/lib/i18n';
import type { NowList, NowRow } from '@/lib/ipc/now';
import { expectAccessible } from '@/test/a11y';
import { ASHAR } from '@/test/prayer';
import { HomeView } from './HomeView';
import type { Moment } from './moments';
import type { Now } from './useNow';

const row = (patch: Partial<NowRow>): NowRow => ({
  kind: 'overdue',
  id: 'x',
  title: 'Call the vendor',
  spaceId: 'work',
  date: '2026-12-18',
  time: null,
  agent: null,
  count: null,
  ...patch,
});

const moment = (patch: Partial<Moment>): Moment => ({
  key: 'todo-t1',
  kind: 'todo',
  id: 't1',
  at: 15 * 60,
  title: 'Review the form',
  ...patch,
});

type Props = ComponentProps<typeof HomeView>;

function setup(list: Partial<NowList>, extra: Partial<Now> = {}, props: Partial<Props> = {}) {
  const reload = vi.fn();
  const api = {
    todosSetDone: vi.fn(() => Promise.resolve({} as never)),
    todosPostpone: vi.fn(() => Promise.resolve({} as never)),
    remindersDone: vi.fn(() => Promise.resolve(null)),
  };
  const calls = {
    onOpenTab: vi.fn(),
    onOpenTodo: vi.fn(),
    onFindings: vi.fn(),
    onOpenAgents: vi.fn(),
    onJoin: vi.fn(),
    onCheckCamera: vi.fn(),
    onPrayed: vi.fn(() => Promise.resolve()),
  };
  const now: Now = {
    list: { rows: [], more: 0, urgent: 0, ...list },
    loading: false,
    failed: false,
    reload,
    ...extra,
  };
  const view = (over: Partial<Props> = {}) => (
    <HomeView
      now={now}
      clock={{ date: '2026-12-19', time: '14:00' }}
      moments={[]}
      api={api}
      focusable
      {...calls}
      {...props}
      {...over}
    />
  );
  const { rerender, ...rest } = render(view());
  return { api, reload, ...calls, ...rest, update: (over: Partial<Props>) => rerender(view(over)) };
}

const headline = (container: HTMLElement) => container.querySelector('.home-lead');

describe('HomeView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says how many findings are ready to check, or which one, and opens them in their Space', async () => {
    const user = userEvent.setup();
    const several = setup({
      rows: [row({ kind: 'findings_ready', id: 'work', title: 'Work', count: 3 })],
    });
    expect(headline(several.container)).toHaveTextContent('3 findings ready to check');
    expect(headline(several.container)).toHaveTextContent('Work');
    await user.click(screen.getByRole('button', { name: 'Check: 3 findings ready to check' }));
    expect(several.onFindings).toHaveBeenCalledWith('work', 'fixed');
    several.unmount();
    // Under a request it is a row of its own, and a single one is named.
    const one = setup({
      rows: [
        row({ kind: 'findings_ready', id: 'work', title: 'Wrong total', count: 1 }),
        row({ kind: 'approval', id: 'a', title: 'Plan', agent: 'APX' }),
      ],
    });
    expect(screen.getByText('Ready to check')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check: Wrong total' }));
    expect(one.onFindings).toHaveBeenCalledWith('work', 'fixed');
    one.unmount();
    // What waits for a reply is after it, and opens the other list.
    const both = setup({
      rows: [
        row({ kind: 'findings_waiting', id: 'work', title: 'Work', count: 2 }),
        row({ kind: 'findings_ready', id: 'work', title: 'Wrong total', count: 1 }),
      ],
    });
    expect(headline(both.container)).toHaveTextContent('Wrong total');
    await user.click(screen.getByRole('button', { name: 'Reply: 2 findings waiting for a reply' }));
    expect(both.onFindings).toHaveBeenCalledWith('work', 'open');
  });

  it('leads with a prayer that is near, after what needs the person, and opens its tab', async () => {
    const ashar = moment({
      key: 'prayer-ashar',
      kind: 'prayer',
      id: 'ashar',
      at: 14 * 60 + 8,
      title: '',
      time: '14:08',
    });
    const near = row({ kind: 'prayer', id: 'ashar', title: 'ashar', time: '14:08', spaceId: null });
    const { container, onOpenTab, unmount } = setup(
      { rows: [row({}), near] },
      {},
      { moments: [ashar] },
    );
    expect(headline(container)).toHaveTextContent('Asr14:08, in 8 min');
    await userEvent.click(
      within(headline(container) as HTMLElement).getByRole('button', { name: 'View' }),
    );
    expect(onOpenTab).toHaveBeenCalledWith('prayer');
    unmount();
    const asked = setup(
      { rows: [row({ kind: 'approval', id: 'a', title: 'Plan', agent: 'APX' }), near] },
      {},
      { moments: [ashar] },
    );
    expect(headline(asked.container)).toHaveTextContent('Plan');
    expect(screen.getByRole('list')).toHaveTextContent('Asr14:08, in 8 min');
    await expectAccessible(asked.container);
  });

  it('leads with a question about a prayer and answers it, also from the list', async () => {
    const rows = [
      row({}),
      row({ kind: 'prayer_ask', id: 'ashar', title: 'ashar', time: '18:14', spaceId: null }),
      row({ kind: 'prayer', id: 'maghrib', title: 'maghrib', time: '18:14', spaceId: null }),
    ];
    const prayerAsk = { ask: ASHAR, minutes: 9 };
    const { container, onPrayed, reload, unmount } = setup({ rows }, {}, { prayerAsk });
    expect(headline(container)).toHaveTextContent(
      'Prayed Asr yet?Maghrib at 18:14, in 9 minutesDone',
    );
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('button', { name: 'Done: Asr' }));
    expect(onPrayed).toHaveBeenCalledWith('ashar');
    await waitFor(() => expect(reload).toHaveBeenCalled());
    unmount();
    const request = row({ kind: 'approval', id: 'a', title: 'Plan', agent: 'APX' });
    const listed = setup({ rows: [request, ...rows] }, {}, { prayerAsk });
    expect(headline(listed.container)).toHaveTextContent('Plan');
    await userEvent.click(
      within(screen.getByRole('list')).getByRole('button', { name: 'Done: Asr' }),
    );
    expect(listed.onPrayed).toHaveBeenCalledTimes(1);
  });

  it('says a prayer as what comes next, and in its own words when its pin is chosen', async () => {
    const isya = moment({
      key: 'prayer-isya',
      kind: 'prayer',
      id: 'isya',
      at: 19 * 60 + 25,
      title: '',
      time: '19:25 WIB',
    });
    const { container } = setup({}, {}, { moments: [isya] });
    expect(headline(container)).toHaveTextContent('Next: Isha, 19:25 WIB');
    await userEvent.click(screen.getByRole('button', { name: 'Isha' }));
    expect(headline(container)).toHaveTextContent('Isha19:25 WIB, in 5 h 25 min');
  });

  it('leads with what needs the person, and keeps the others as short rows', async () => {
    const { container, onOpenAgents } = setup({
      rows: [
        row({ kind: 'agent_working', id: 'c', title: 'api', agent: 'claude' }),
        row({ kind: 'agent_done', id: 'b', title: 'site', agent: 'codex' }),
        row({ kind: 'approval', id: 'a', title: 'Plan', agent: 'APX' }),
      ],
      urgent: 1,
    });
    expect(headline(container)).toHaveTextContent('PlanAPX is waiting for your answer');
    const list = screen.getByRole('list');
    expect(list).toHaveTextContent('apiClaude is working');
    expect(list).toHaveTextContent('siteCodex finished: your turn');
    // Each agent shows its own mark, and only the one that works moves.
    expect(list.querySelector('svg[data-agent="codex"]')).not.toBeNull();
    expect(list.querySelectorAll('.work-bars')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(onOpenAgents).toHaveBeenCalled();
  });

  it('lets the lapwing act out what leads, and holds it still while the panel is closed', () => {
    const rows = [row({ kind: 'agent_working', id: 'a', title: 'pewit', agent: 'claude' })];
    const { container, update } = setup({ rows }, {}, { bird: true });
    expect(container.querySelector('.lapwing')).toHaveAttribute('data-loop', 'peck');
    update({ focusable: false });
    expect(container.querySelector('.lapwing')).toHaveAttribute('data-still', 'true');
    update({ bird: false });
    expect(container.querySelector('.lapwing')).toBeNull();
  });

  it('shows how long the lead agent has worked, when its start is known', () => {
    const rows = [row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' })];
    const { container, update } = setup({ rows }, {}, { elapsedMs: () => 134_000 });
    expect(headline(container)).toHaveTextContent('Claude is working, 2 min 14 s');
    update({ elapsedMs: () => null });
    expect(headline(container)).toHaveTextContent(/Claude is working$|Claude is workingView$/);
  });

  it('names the APX profile an agent runs in', () => {
    setup({ rows: [row({ kind: 'agent_working', id: 'a', title: 'pewit', agent: 'AIF (pro)' })] });
    expect(screen.getByText('AIF (pro) is working')).toBeInTheDocument();
  });

  it('keeps the list short with many agents, and says how many are not shown', () => {
    setup({
      rows: [
        row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' }),
        ...['a', 'b', 'c', 'd', 'e'].map((id) =>
          row({ kind: 'agent_done', id, title: `site-${id}`, agent: 'codex' }),
        ),
      ],
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('+2 agents')).toBeInTheDocument();
  });

  it('says calmly that nothing needs the person, and what comes next', () => {
    const { container } = setup({}, {}, { moments: [moment({})] });
    expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(headline(container)).toHaveTextContent('Next: Review the form, 3:00 PM');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows nothing while the first read is on its way', () => {
    const { container } = setup({}, { loading: true });
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText('Nothing needs you right now.')).toBeNull();
  });

  it('completes or postpones the todo that leads, then reads the list again', async () => {
    const { api, reload } = setup({ rows: [row({})] });
    expect(screen.getByText(/^Overdue, /)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Move to tomorrow: Call the vendor' }),
    );
    expect(api.todosPostpone).toHaveBeenCalledWith('x', 'tomorrow');
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'Mark done: Call the vendor' }));
    expect(api.todosSetDone).toHaveBeenCalledWith('x', true);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it('completes or postpones a todo in the list too', async () => {
    const { api } = setup({
      rows: [row({ kind: 'approval', id: 'a1', title: 'Plan', agent: 'APX' }), row({})],
    });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mark done: Call the vendor' }));
    expect(api.todosSetDone).toHaveBeenCalledWith('x', true);
    await userEvent.click(
      screen.getByRole('button', { name: 'Move to tomorrow: Call the vendor' }),
    );
    expect(api.todosPostpone).toHaveBeenCalledWith('x', 'tomorrow');
  });

  it('finishes a reminder and shows its time', async () => {
    const { api } = setup({
      rows: [row({ kind: 'reminder', id: 'r1', title: 'Stand-up', time: '09:30' })],
    });
    expect(screen.getByText(/At 9:30/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark done: Stand-up' }));
    expect(api.remindersDone).toHaveBeenCalledWith('r1');
  });

  it('offers "more" when the list was cut, and still reloads when an action fails', async () => {
    const { onOpenTab, api, reload } = setup({ rows: [row({}), row({ id: 'y' })], more: 3 });
    api.todosSetDone.mockRejectedValueOnce(new Error('no') as never);
    await userEvent.click(screen.getByRole('button', { name: '3 more' }));
    expect(onOpenTab).toHaveBeenCalledWith('todos');
    await userEvent.click(
      screen.getAllByRole('button', { name: 'Mark done: Call the vendor' })[0] as HTMLElement,
    );
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('opens a todo from its title, in the headline and in the rows, and a reminder about one', async () => {
    const { container, onOpenTodo } = setup(
      {
        rows: [
          row({ id: 't1', title: 'First' }),
          row({ kind: 'due_today', id: 't2', title: 'Second' }),
          row({ kind: 'reminder', id: 'r1', title: 'About the third' }),
          row({ kind: 'reminder', id: 'r2', title: 'On its own' }),
        ],
      },
      {},
      { todoOfReminder: (id) => (id === 'r1' ? 't3' : null) },
    );
    expect(headline(container)?.querySelector('button')).not.toBeNull();
    for (const title of ['First', 'Second', 'About the third']) {
      await userEvent.click(screen.getByRole('button', { name: title }));
    }
    expect(onOpenTodo.mock.calls).toEqual([['t1'], ['t2'], ['t3']]);
    expect(screen.queryByRole('button', { name: 'On its own' })).toBeNull();
  });

  describe('the day line', () => {
    const pin = (name: string) => {
      const found = screen.getAllByRole('button', { name });
      return found.find((one) => one.hasAttribute('aria-pressed')) as HTMLElement;
    };

    it('says a chosen moment in the headline, and goes back to now', async () => {
      const { container, onOpenTodo } = setup({ rows: [row({})] }, {}, { moments: [moment({})] });
      await userEvent.click(pin('Review the form'));
      expect(pin('Review the form')).toHaveAttribute('aria-pressed', 'true');
      expect(headline(container)).toHaveTextContent('Review the form3:00 PM, in 1 h');
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      expect(onOpenTodo).toHaveBeenCalledWith('t1');
      await userEvent.click(pin('Now, 2:00 PM'));
      expect(headline(container)).toHaveTextContent('Call the vendor');
    });

    it('goes through the moments that share a pin', async () => {
      const { container } = setup(
        {},
        {},
        {
          moments: [moment({}), moment({ key: 'todo-t2', id: 't2', title: 'Send it', at: 905 })],
        },
      );
      await userEvent.click(pin('Review the form and 1 more'));
      expect(headline(container)).toHaveTextContent('Review the form');
      await userEvent.click(pin('Review the form and 1 more'));
      expect(headline(container)).toHaveTextContent('Send it');
    });

    it('starts at now again after the panel was closed, and when the moment is gone', async () => {
      const { container, update } = setup({}, {}, { moments: [moment({})] });
      await userEvent.click(pin('Review the form'));
      update({ focusable: false });
      update({ focusable: true });
      expect(headline(container)).toHaveTextContent('Nothing needs you');
      await userEvent.click(pin('Review the form'));
      update({ moments: [] });
      expect(headline(container)).toHaveTextContent('Nothing needs you');
    });

    it('offers a look at the camera beside Join, only when the meeting is near', async () => {
      const user = userEvent.setup();
      const meeting = moment({
        key: 'meeting-m1',
        kind: 'meeting',
        id: 'm1',
        at: 14 * 60 + 5,
        ends: 15 * 60,
        title: 'Weekly review',
        canJoin: true,
      });
      const { onCheckCamera, onJoin, update } = setup({}, {}, { moments: [meeting] });
      await user.click(
        screen.getByRole('button', { name: 'Check the camera before Weekly review' }),
      );
      expect(onCheckCamera).toHaveBeenCalledOnce();
      expect(onJoin).not.toHaveBeenCalled();
      // A meeting in a room has nobody to be seen by.
      update({ moments: [{ ...meeting, canJoin: false }] });
      expect(screen.queryByRole('button', { name: /Check the camera/ })).toBeNull();
      // Chosen on the line hours before: Join is there, the mirror is not yet.
      update({ moments: [{ ...meeting, at: 17 * 60, ends: 18 * 60 }] });
      await user.click(screen.getByRole('button', { name: /Weekly review/ }));
      expect(screen.getByRole('button', { name: 'Join Weekly review' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Check the camera/ })).toBeNull();
    });

    it('names the prayers in a meeting on a line of their own', () => {
      const meeting = moment({
        ...{ key: 'meeting-m1', kind: 'meeting', id: 'm1', title: 'Weekly review' },
        ...{ at: 14 * 60 + 5, ends: 16 * 60 },
        prayers: [
          { name: 'ashar', time: '15:20' },
          { name: 'maghrib', time: '18:14 WIB' },
        ],
      });
      setup({}, {}, { moments: [meeting] });
      expect(screen.getByText('2:05 PM, in 5 min')).toBeInTheDocument();
      expect(screen.getByText('Asr 15:20, Maghrib 18:14 WIB during it')).toBeInTheDocument();
    });

    it('leads with a meeting about to start, but never over a request', async () => {
      const meeting = moment({
        key: 'meeting-m1',
        kind: 'meeting',
        id: 'm1',
        title: 'Design review',
        at: 14 * 60 + 5,
        ends: 15 * 60,
        canJoin: true,
      });
      const { container, onJoin } = setup({ rows: [row({})] }, {}, { moments: [meeting] });
      expect(headline(container)).toHaveTextContent('Design review2:05 PM, in 5 min');
      // The todo that gave way keeps its place in the list.
      expect(screen.getByRole('list')).toHaveTextContent('Call the vendor');
      await userEvent.click(screen.getByRole('button', { name: 'Join Design review' }));
      expect(onJoin).toHaveBeenCalledWith('m1');
      const asked = setup(
        { rows: [row({ kind: 'approval', id: 'a1', title: 'Plan', agent: 'APX' })] },
        {},
        { moments: [meeting] },
      );
      expect(headline(asked.container)).toHaveTextContent('Plan');
    });
  });

  it('shows how much of the limit is used, and opens the Code tab', async () => {
    const usage: HomeUsage = {
      percent: 62,
      week: 38,
      label: 'Claude',
      account: null,
      level: 'ok',
      resetsAt: 1,
      resetsIn: 75 * 60_000,
      clock: 0.75,
      weekClock: 0.5,
      usedFiveHour: 100,
    };
    const { onOpenTab } = setup({}, {}, { usage });
    const dial = screen.getByRole('button', {
      name: 'Open agent usage. 5 hour limit: 62% used. Resets in 1 h 15 min',
    });
    expect(dial).toHaveTextContent('62%');
    await userEvent.click(dial);
    expect(onOpenTab).toHaveBeenCalledWith('code');
  });

  it('keeps names and roles, in English and Indonesian', async () => {
    const { container } = setup(
      {
        rows: [
          row({ kind: 'approval', id: 'a1', title: 'Plan', agent: 'codex' }),
          row({ kind: 'agent_working', id: 'w', title: 'api', agent: 'claude' }),
          row({}),
        ],
        more: 1,
      },
      {},
      { bird: true, moments: [moment({})] },
    );
    await expectAccessible(container);
    await i18n.changeLanguage('id');
    expect(await screen.findByRole('group', { name: 'Hari ini' })).toBeInTheDocument();
    expect(screen.getByText('codex menunggu jawaban Anda')).toBeInTheDocument();
  });
});
