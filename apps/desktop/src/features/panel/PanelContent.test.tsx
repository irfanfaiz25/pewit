import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { fakeReminders, reminder } from '@/features/reminders/testing';
import { aSnapshot, todoStore } from '@/features/todos/open/testing';
import { quietPrivacy, quietSecrets } from '@/features/notes/testing';
import type { CaptureController } from '@/features/capture/useCapture';
import type { DataApi } from '@/lib/ipc/data';
import { PanelContent } from './PanelContent';
import type { PanelSession } from './usePanelSession';

const controller = (state: CaptureController['state']): CaptureController => ({
  state,
  start: vi.fn(),
  dismiss: vi.fn(),
  copy: vi.fn(),
  openLink: vi.fn(),
  openSettings: vi.fn(),
});

function session(overrides: Partial<PanelSession> = {}): PanelSession {
  return {
    workspace: {
      todos: [],
      counts: { today: 0, overdue: 0, upcoming: 0, open: 0, done: 0 },
      view: 'open',
      spaces: [],
      loading: false,
      error: null,
      lastDeleted: null,
    },
    notes: {
      notes: [],
      loading: false,
      error: null,
      lastDeleted: null,
      privacy: quietPrivacy(),
      secrets: quietSecrets(),
    },
    docs: { docs: [], loading: false, error: null, lastDeleted: null },
    checkins: { pending: [], history: [], templates: [], error: null },
    reminders: fakeReminders(),
    now: { date: '2026-12-16', time: '08:00' },
    tab: 'todos',
    setTab: vi.fn(),
    searching: false,
    setSearching: vi.fn(),
    openHit: vi.fn(),
    ...overrides,
  } as unknown as PanelSession;
}

const api = {
  todosParse: vi.fn(() => Promise.resolve({ title: '', dueDate: null, dueTime: null })),
  remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
  search: vi.fn(() => Promise.resolve([])),
} as unknown as DataApi;

const idle = controller({ status: 'idle' });

describe('PanelContent', () => {
  it('shows the todos in a tab panel named by the active tab', async () => {
    await i18n.changeLanguage('en');
    render(<PanelContent session={session()} capture={idle} api={api} />);
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', 'panel-tab-todos');
    expect(screen.getByRole('list', { name: 'Todos' })).toBeInTheDocument();
  });

  it('shows the notes on the notes tab', async () => {
    await i18n.changeLanguage('en');
    render(<PanelContent session={session({ tab: 'notes' })} capture={idle} api={api} />);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'panel-tab-notes');
    expect(screen.getByRole('list', { name: 'Notes' })).toBeInTheDocument();
  });

  it('shows the docs on the docs tab', async () => {
    await i18n.changeLanguage('en');
    render(<PanelContent session={session({ tab: 'docs' })} capture={idle} api={api} />);
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'panel-tab-docs');
    expect(screen.getByRole('list', { name: 'Docs' })).toBeInTheDocument();
  });

  it('shows the footer only under the tab content', async () => {
    await i18n.changeLanguage('en');
    const { rerender } = render(
      <PanelContent session={session()} capture={idle} api={api} footer={<p>timings</p>} />,
    );
    expect(screen.getByText('timings')).toBeInTheDocument();
    rerender(
      <PanelContent
        session={session({ searching: true })}
        capture={idle}
        api={api}
        footer={<p>timings</p>}
      />,
    );
    expect(screen.queryByText('timings')).toBeNull();
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it('leaves the next reminder out over Home and the music (Home has it on its day line)', async () => {
    await i18n.changeLanguage('en');
    const withNext = session({ reminders: fakeReminders([reminder()]) });
    const view = (homeKey?: 'home' | 'music') => (
      <PanelContent
        session={withNext}
        capture={idle}
        api={api}
        home={homeKey && <p>own tab</p>}
        homeKey={homeKey}
      />
    );
    const { rerender } = render(view());
    expect(screen.getByText(/Call vendor/)).toBeInTheDocument();
    for (const own of ['home', 'music'] as const) {
      rerender(view(own));
      expect(screen.queryByText(/Call vendor/)).toBeNull();
    }
  });

  it('puts a capture result before search and tabs', async () => {
    await i18n.changeLanguage('en');
    render(
      <PanelContent
        session={session({ searching: true })}
        capture={controller({ status: 'error', code: 'no_permission' } as never)}
        api={api}
      />,
    );
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
  });

  it.each([
    [{}, undefined, 'All todos'],
    [{ searching: true }, undefined, 'Search'],
    [{ tab: 'notes' as const }, undefined, 'Back'],
    [{}, 'home' as const, 'Home'],
  ])('opens a todo over what is shown, which stays behind it (%o)', async (what, homeKey, back) => {
    await i18n.changeLanguage('en');
    const store = todoStore(aSnapshot());
    const closeTodo = vi.fn();
    const view = (openTodo: string | null) => (
      <PanelContent
        session={session({ ...what, openTodo, closeTodo })}
        capture={idle}
        api={{ ...api, ...store.api }}
        home={homeKey && <p>own tab</p>}
        homeKey={homeKey}
      />
    );
    const { container, rerender } = render(view(null));
    const behind = container.firstElementChild;
    const shown = behind?.firstElementChild;
    rerender(view('t1'));
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Water the plants');
    expect(behind).toHaveClass('hidden');
    expect(behind?.firstElementChild).toBe(shown);
    await userEvent.click(screen.getByRole('button', { name: back }));
    await waitFor(() => expect(closeTodo).toHaveBeenCalled());
    rerender(view(null));
    expect(behind).not.toHaveClass('hidden');
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
  });
});
