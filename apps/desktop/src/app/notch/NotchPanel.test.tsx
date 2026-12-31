import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { aState, aTrack } from '@/test/music';
import { aPrayerState, ASHAR, OFF, RAMADAN } from '@/test/prayer';
import type { PrayerState } from '@/lib/ipc/prayer';
import type { UpdaterState } from '@/lib/ipc/updater';
import { dateThere } from '@/features/prayer/times';
import type { MusicState } from '@/lib/ipc/music';
import { reminder } from '@/features/reminders/testing';
import { aSnapshot } from '@/features/todos/open/testing';
import { NotchPanel } from './NotchPanel';

/** Events the page listens to, so a test can send one. */
const handlers = new Map<string, (event: { payload: unknown }) => void>();
/** How many todos are overdue; the Todos tab has a dot while it is more than none. */
let overdue = 0;
/** How many things the Now list says are urgent (the closed notch becomes the pill). */
let urgent = 0;
/** The lapwing's setting (D-125); off unless a test turns it on, so the plain notch tests keep their notch. */
let mascot: 'off' | 'calm' | 'lively' = 'off';
/** The island's timer (D-138): none unless a test starts one. */
let timer: unknown = null;
/** The music module (D-143): off unless a test turns it on. */
let music: MusicState | null = null;
/** Prayer times (Phase 20): off unless a test turns them on. */
let prayer: PrayerState = OFF;
/** The version that waits (D-141): none unless a test has one. */
let updater: Partial<UpdaterState> | null = null;

/** Whether the native glass is behind the open panel (D-167). */
let glass = false;

/** Whether there is any finding (the Findings tab shows from the first one on). */
let findings = false;
let waiting: object[] = [];
let reminders: object[] = [];

const layout = {
  hasNotch: true,
  attached: false,
  ear: 14,
  collapsed: { x: 610, y: 0, width: 220, height: 38 },
  pill: { x: 560, y: 0, width: 336, height: 38 },
  peek: { x: 500, y: 0, width: 448, height: 40 },
  expanded: { x: 400, y: 0, width: 668, height: 530 },
  island: { x: 500, y: 0, width: 448, height: 90 },
  track: { x: 480, y: 0, width: 486, height: 112 },
  gap: 0,
  floatOffset: 0,
};

const invoke = vi.fn((command: string, args?: unknown): Promise<unknown> => {
  void args;
  switch (command) {
    case 'prayer_get':
      return Promise.resolve(prayer);
    case 'music_get':
      return Promise.resolve(music);
    case 'notch_glass_get':
      return Promise.resolve(glass);
    case 'findings_any':
      return Promise.resolve(findings);
    case 'findings_list':
    case 'projects_list':
      return Promise.resolve([]);
    case 'reminders_list':
      return Promise.resolve(reminders);
    case 'todos_snapshot':
      return Promise.resolve(aSnapshot());
    case 'timer_get':
      return Promise.resolve(timer);
    case 'notch_layout':
      return Promise.resolve(layout);
    case 'spaces_list':
      return Promise.resolve([
        {
          id: 'work',
          name: 'Work',
          color: 'sage',
          position: 1,
          archived: false,
          createdAt: 0,
          updatedAt: 0,
        },
      ]);
    case 'island_status_get':
      return Promise.resolve(true);
    case 'island_mascot_get':
      return Promise.resolve(mascot);
    case 'island_mascot_quiet':
      return Promise.resolve(false);
    case 'usage_enabled_get':
      return Promise.resolve(false);
    case 'now_list':
      return Promise.resolve({ rows: waiting, more: 0, urgent });
    case 'todos_counts':
      return Promise.resolve({ today: 1, upcoming: 0, overdue, open: 1, done: 0 });
    case 'updater_state':
      return Promise.resolve(updater);
    case 'todos_sorts_get':
      return Promise.resolve({});
    case 'todos_list':
    case 'todos_done_hidden_get':
    case 'steps_counts':
    case 'series_badges':
    case 'notes_list':
    case 'docs_list':
    case 'checkin_templates_list':
      return Promise.resolve([]);
    default:
      // Any other list is empty; anything else has no answer.
      return Promise.resolve(command.endsWith('_list') ? [] : null);
  }
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: unknown) => invoke(command, args),
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (name: string, callback: (event: { payload: unknown }) => void) => {
    handlers.set(name, callback);
    return Promise.resolve(() => handlers.delete(name));
  },
}));

async function openPanel() {
  render(<NotchPanel />);
  await act(async () => {});
  await act(async () => handlers.get('notch://open')?.({ payload: null }));
  await waitFor(() => expect(screen.getByRole('tablist', { name: 'Sections' })).toBeVisible());
}

const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

/** Opens a tab that is not one of the first four. */
async function openFromMore(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: /^More/ }));
  await user.click(await screen.findByRole('menuitemradio', { name }));
}

describe('NotchPanel (the open panel)', () => {
  beforeEach(async () => {
    handlers.clear();
    invoke.mockClear();
    overdue = 0;
    waiting = [];
    reminders = [];
    urgent = 0;
    mascot = 'off';
    timer = null;
    music = null;
    prayer = OFF;
    updater = null;
    findings = false;
    glass = false;
    await i18n.changeLanguage('en');
  });

  it('asks the native side for the open frame', async () => {
    await openPanel();
    expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'expanded' });
  });

  it('is solid black without the glass', async () => {
    await openPanel();
    expect(document.querySelector('[data-glass]')).toBeNull();
    expect(screen.queryByTestId('glass-ground')).toBeNull();
    expect(document.querySelector<HTMLElement>('[style*="clip-path"]')).toHaveClass('bg-notch');
  });

  it('fades into the glass, and tells the native side its shape (D-167)', async () => {
    glass = true;
    await openPanel();
    const body = document.querySelector<HTMLElement>('[data-glass]');
    expect(body).not.toHaveClass('bg-notch');
    expect(screen.getByTestId('glass-ground')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('notch_glass_shape', {
      shape: { width: 640, height: 530, radius: 34, topRadius: 0 },
      motion: 'expand',
    });
  });

  it('shows the tabs at the top of the panel', async () => {
    await openPanel();
    // The panel opens on Home, the Now list.
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Add a todo' })).toBeInTheDocument();
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
  });

  it('has the Findings tab from the first finding on, and folds before a picture is taken', async () => {
    findings = true;
    const user = userEvent.setup();
    await openPanel();
    await openFromMore(user, 'Findings');
    expect(await screen.findByRole('tab', { name: 'Findings' })).toBeInTheDocument();
    await act(async () => handlers.get('notch://fold')?.({ payload: null }));
    await waitFor(() => expect(document.querySelector('[data-panel-open]')).toBeNull());
  });

  it('says with a dot that findings wait, and counts them under More', async () => {
    findings = true;
    waiting = [
      { kind: 'findings_ready', id: 'findings-work', title: 'Work', count: 3, spaceId: 'work' },
      { kind: 'findings_waiting', id: 'findings-home', title: 'Total', count: 1, spaceId: 'home' },
    ];
    const user = userEvent.setup();
    await openPanel();
    await user.click(await screen.findByRole('button', { name: 'More, something waits for you' }));
    expect(
      await screen.findByRole('menuitemradio', { name: 'Findings, 4 waiting' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Arrange tabs…' }));
    expect(invoke).toHaveBeenCalledWith('settings_open', { section: 'notch' });
  });

  it('opens Findings from the message about a saved one', async () => {
    findings = true;
    render(<NotchPanel />);
    await act(async () => {});
    await act(async () =>
      handlers.get('island://show')?.({
        payload: {
          id: 7,
          kind: 'finding',
          title: 'Saved in New checkout',
          detail: 'The total is wrong',
          reminderId: null,
          agent: null,
          findingId: 'f1',
          stayMs: 6000,
        },
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Open Findings/ }));
    expect(await screen.findByRole('tab', { name: 'Findings' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('opens the todo from the message of its reminder', async () => {
    reminders = [reminder({ target: { kind: 'todo', id: 't1' }, state: 'notified' })];
    render(<NotchPanel />);
    await act(async () => {});
    await act(async () =>
      handlers.get('island://show')?.({
        payload: {
          ...{ id: 8, kind: 'reminder', title: 'Water the plants', detail: '', stayMs: 6000 },
          ...{ reminderId: 'r1', agent: null },
        },
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Open the reminder/ }));
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Water the plants');
  });

  it('opens a todo over Home and goes back to it; another tab takes its place', async () => {
    waiting = [{ kind: 'overdue', id: 't1', title: 'Water the plants', date: '2026-12-18' }];
    const user = userEvent.setup();
    await openPanel();
    const row = () => screen.findByRole('button', { name: 'Water the plants' });
    await user.click(await row());
    expect(await screen.findByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull());
    // Esc closed the todo, not the panel, and the row has the focus again.
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
    expect(await row()).toHaveFocus();
    await user.click(await row());
    await screen.findByRole('textbox', { name: 'Title' });
    await user.click(screen.getByRole('tab', { name: /^Todos/ }));
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
    // Home is the tab it was opened from; choosing that one closes it too.
    await user.click(screen.getByRole('tab', { name: 'Home' }));
    await user.click(await row());
    await screen.findByRole('textbox', { name: 'Title' });
    await user.click(screen.getByRole('tab', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull());
  });

  it('takes the pointer in the whole window while a menu is open, which may hang under it (KI-063)', async () => {
    // A short tab: 40 of the header and 200 of content.
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    const user = userEvent.setup();
    await openPanel();
    const zone = () => {
      const last = invoke.mock.calls.filter(([command]) => command === 'notch_set_body').at(-1);
      return (last?.[1] as { body: number | null }).body;
    };
    await waitFor(() => expect(zone()).toBe(240));
    await user.click(screen.getByRole('button', { name: /Space: Work/ }));
    await waitFor(() => expect(zone()).toBe(530));
    // Beside the menu: it closes, and the panel stays.
    await user.click(document.body);
    expect(screen.queryByRole('group', { name: 'Spaces' })).toBeNull();
    expect(document.querySelector('[data-panel-open]')).not.toBeNull();
    await waitFor(() => expect(zone()).toBe(240));
    height.mockRestore();
  });

  it('puts the Space on the left of the header and the tools on the right', async () => {
    await openPanel();
    expect(screen.getByRole('button', { name: /Work/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeInTheDocument();
  });

  it('rests as the pill with the time of a running timer, and opens the Timer tab', async () => {
    timer = {
      kind: 'countdown',
      phase: 'focus',
      durationMs: 600_000,
      bankedMs: 0,
      runningSince: Date.now(),
      ended: false,
      round: 1,
      todo: null,
    };
    const user = userEvent.setup();
    render(<NotchPanel />);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'pill' }));
    await waitFor(() => expect(screen.getByTestId('pill-timer')).toHaveTextContent('10m'));
    expect(
      screen.getByRole('button', { name: 'Open the panel: a timer is on' }),
    ).toBeInTheDocument();
    await act(async () => handlers.get('notch://open')?.({ payload: null }));
    await openFromMore(user, 'Timer');
    expect(screen.getByRole('timer')).toHaveTextContent(/^(10:00|9:59)$/);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  const heard = (state: MusicState) =>
    act(async () => handlers.get('music://changed')?.({ payload: state }));

  it('rests as the pill while music plays, and keeps music out of the tabs while it is off', async () => {
    music = aState({ prefs: { enabled: false, style: 'aura', announce: true }, track: null });
    render(<NotchPanel />);
    await act(async () => {});
    expect(screen.queryByTestId('music-pill')).toBeNull();
    fireEvent.click(screen.getByText('More'));
    expect(screen.queryByText('Music')).toBeNull();
    await heard(aState());
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'pill' }));
    expect(screen.getByTestId('music-pill')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Open the panel: Evening Porch is playing' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Music', hidden: true })).toBeInTheDocument();
  });

  it('has a Prayer times tab only while they are on with a city, and goes Home when they are turned off', async () => {
    const user = userEvent.setup();
    await openPanel();
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('menuitemradio', { name: 'Prayer times' })).toBeNull();
    await user.keyboard('{Escape}');
    prayer = aPrayerState();
    await act(async () => handlers.get('prayer:changed')?.({ payload: null }));
    await openFromMore(user, 'Prayer times');
    expect(screen.getByRole('list', { name: /Prayer times of today/ })).toBeInTheDocument();
    prayer = OFF;
    await act(async () => handlers.get('prayer:changed')?.({ payload: null }));
    expect(screen.queryByRole('tab', { name: 'Prayer times' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  });

  /** Ashar in this many minutes from now, wherever the tests run. */
  const ashar = (inMinutes: number) => {
    const at = (Math.floor(Date.now() / 60_000) + inMinutes) * 60_000;
    return aPrayerState({
      date: dateThere(Date.now(), 'WIB'),
      today: null,
      next: { name: 'ashar', at, estimate: false },
    });
  };

  it('names a prayer in its last minutes in the closed notch, over late todos and music', async () => {
    prayer = ashar(8);
    urgent = 2;
    music = aState();
    render(<NotchPanel />);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'pill' }));
    expect(await screen.findByTestId('pill-prayer')).toHaveTextContent(/^[78]$/);
    expect(screen.getByRole('button', { name: /^Open Pewit: Asr in [78] min$/ })).toBeVisible();
    expect(screen.queryByTestId('music-pill')).toBeNull();
  });

  it('leaves the closed notch alone earlier, and while a timer is on', async () => {
    prayer = ashar(30);
    const { unmount } = render(<NotchPanel />);
    await act(async () => {});
    expect(screen.queryByTestId('pill-prayer')).toBeNull();
    unmount();
    prayer = ashar(8);
    timer = {
      kind: 'countdown',
      phase: 'focus',
      durationMs: 600_000,
      bankedMs: 0,
      runningSince: Date.now(),
      ended: false,
      round: 1,
      todo: null,
    };
    render(<NotchPanel />);
    expect(await screen.findByTestId('pill-timer')).toBeInTheDocument();
    expect(screen.queryByTestId('pill-prayer')).toBeNull();
  });

  it('opens the Prayer times tab from a message, and its reminders in Settings', async () => {
    prayer = { ...aPrayerState(), ...ashar(8), today: aPrayerState().today };
    render(<NotchPanel />);
    await act(async () => {});
    await act(async () =>
      handlers.get('island://show')?.({
        payload: {
          id: 11,
          kind: 'prayer',
          title: 'Asr in 8 minutes',
          detail: '15:20, Kota Bandung',
          prayer: { name: 'ashar', at: prayer.next?.at },
          stayMs: 8000,
        },
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Open the Prayer times tab/ }));
    expect(await screen.findByRole('tab', { name: 'Prayer times' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remind me' }));
    expect(invoke).toHaveBeenCalledWith('settings_open', { section: 'prayer' });
  });

  it('asks on Home when Ramadan starts, and counts down to the end of the fast', async () => {
    prayer = aPrayerState({ date: '2027-02-05', ramadan: RAMADAN });
    render(<NotchPanel />);
    await act(async () => {});
    await userEvent.click(screen.getByRole('button', { name: 'Open Pewit' }));
    const yes = await screen.findByRole('button', { name: 'Yes' });
    fireEvent.click(yes);
    expect(invoke).toHaveBeenCalledWith('prayer_ramadan', { first: '2027-02-08', days: null });

    const at = (Math.floor(Date.now() / 60_000) + 125) * 60_000;
    prayer = aPrayerState({
      ...{ date: dateThere(Date.now(), 'WIB'), today: null, next: null },
      ...{ ramadan: { ...RAMADAN, open: false }, fast: { name: 'iftar', at, estimate: false } },
    });
    await act(async () => handlers.get('prayer:changed')?.({ payload: null }));
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
    expect(screen.getByText(/^Iftar .*in 2 h [45] min$/)).toBeInTheDocument();
    prayer = { ...prayer, prefs: { ...prayer.prefs, onHome: false } };
    await act(async () => handlers.get('prayer:changed')?.({ payload: null }));
    expect(screen.queryByText(/^Iftar /)).toBeNull();
  });

  it('shows a newer Pewit before the question about Ramadan, which can wait for weeks', async () => {
    prayer = aPrayerState({ date: '2027-02-05', ramadan: RAMADAN });
    updater = {
      ...{ available: { version: '1.2.0', notes: null }, skipped: false },
      phase: { kind: 'idle' },
    };
    await openPanel();
    expect(await screen.findByRole('button', { name: 'Install' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
    updater = { ...updater, skipped: true };
    await act(async () => handlers.get('updater://changed')?.({ payload: null }));
    expect(await screen.findByRole('button', { name: 'Yes' })).toBeInTheDocument();
  });

  it('answers a question about a prayer from the message, and reads Home again', async () => {
    const asking = aPrayerState({ ask: { ...ASHAR, endsAt: Date.now() + 30 * 60_000 } });
    prayer = asking;
    render(<NotchPanel />);
    await act(async () => {});
    await act(async () =>
      handlers.get('island://show')?.({
        payload: {
          ...{ id: 12, kind: 'prayer_ask', title: 'Prayed Asr yet?', detail: 'Maghrib at 18:14' },
          ...{ ask: asking.ask, later: true, stayMs: 15_000 },
        },
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(invoke).toHaveBeenCalledWith('prayer_mark', { prayer: 'ashar', done: true });
    const reads = () => invoke.mock.calls.filter(([command]) => command === 'now_list').length;
    const before = reads();
    prayer = { ...asking, prayed: true };
    await act(async () => handlers.get('prayer:changed')?.({ payload: null }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it('lets what waits for the person, and the timer, win over music in the pill', async () => {
    music = aState();
    urgent = 2;
    const { unmount } = render(<NotchPanel />);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('music_get', undefined));
    await act(async () => {});
    expect(screen.queryByTestId('music-pill')).toBeNull();
    unmount();
    urgent = 0;
    timer = {
      kind: 'stopwatch',
      phase: 'focus',
      durationMs: 0,
      bankedMs: 0,
      runningSince: Date.now(),
      ended: false,
      round: 1,
      todo: null,
    };
    render(<NotchPanel />);
    await waitFor(() => expect(screen.getByTestId('pill-timer')).toBeInTheDocument());
    expect(screen.queryByTestId('music-pill')).toBeNull();
  });

  it('shows what plays on Home and in its tab, and goes Home when the module is turned off', async () => {
    music = aState();
    const user = userEvent.setup();
    await openPanel();
    expect(screen.getByTestId('music-strip')).toBeInTheDocument();
    await openFromMore(user, 'Music');
    expect(screen.getByTestId('music-tab')).toBeInTheDocument();
    await heard(aState({ prefs: { enabled: false, style: 'aura', announce: true }, track: null }));
    expect(screen.queryByTestId('music-tab')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  });

  it('grows the larger island for a new track, and a click on it opens the Music tab', async () => {
    music = aState();
    const user = userEvent.setup();
    render(<NotchPanel />);
    await act(async () => {});
    await act(async () =>
      handlers.get('island://show')?.({
        payload: { id: 9, kind: 'track', title: 'Evening Porch', detail: '', stayMs: 4000 },
      }),
    );
    await waitFor(() => expect(screen.getByTestId('music-message')).toBeInTheDocument());
    expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'track' });
    await user.click(screen.getByRole('button', { name: 'Open the Music tab: Evening Porch' }));
    expect(await screen.findByTestId('music-tab')).toBeInTheDocument();
  });

  it('says a new track in plain words when it already ended', async () => {
    music = aState({ track: aTrack() });
    render(<NotchPanel />);
    await act(async () => {});
    await heard(aState({ track: null }));
    await act(async () =>
      handlers.get('island://show')?.({
        payload: { id: 9, kind: 'track', title: 'Evening Porch', detail: 'Sky', stayMs: 4000 },
      }),
    );
    expect(await screen.findByText('Evening Porch')).toBeInTheDocument();
    expect(screen.queryByTestId('music-message')).toBeNull();
  });

  it('starts a Pomodoro from the empty Timer tab', async () => {
    const user = userEvent.setup();
    await openPanel();
    await openFromMore(user, 'Timer');
    await user.click(screen.getByRole('button', { name: 'Pomodoro' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(invoke).toHaveBeenCalledWith('timer_act', {
      action: { do: 'start', kind: 'pomodoro', minutes: null, todo: null },
    });
  });

  it('changes tab', async () => {
    const user = userEvent.setup();
    await openPanel();
    await user.click(screen.getByRole('tab', { name: 'Notes' }));
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Home' }));
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the tabs the person chose, and goes Home when the open tab is hidden', async () => {
    const user = userEvent.setup();
    await openPanel();
    await user.click(screen.getByRole('tab', { name: 'Notes' }));
    await act(async () =>
      handlers.get('notch://modules')?.({
        payload: { order: ['docs', 'todos'], hidden: ['notes'] },
      }),
    );
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('title'))).toEqual([
      'Home',
      'Docs',
      'Todos',
      'Check-in',
    ]);
    // Notes was open: Home takes over.
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens the Code tab, which explains itself while the reader is off and reads nothing more', async () => {
    const user = userEvent.setup();
    await openPanel();
    await openFromMore(user, 'Code');
    expect(screen.getByRole('tab', { name: 'Code' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('button', { name: 'Turn on' })).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'panel-tabpanel-code');
    expect(invoke).toHaveBeenCalledWith('usage_enabled_get', undefined);
    expect(invoke).not.toHaveBeenCalledWith('usage_summary', expect.anything());
    // Back to Home.
    await user.click(screen.getByRole('tab', { name: 'Home' }));
    expect(screen.getByText('Nothing needs you right now.')).toBeInTheDocument();
  });

  it('marks the Todos tab while something is overdue and it is not the chosen one', async () => {
    overdue = 2;
    const user = userEvent.setup();
    await openPanel();
    const todos = screen.getByRole('tab', { name: 'Todos' });
    await waitFor(() => expect(todos.querySelector('.bg-clay')).not.toBeNull());
    await user.click(todos);
    expect(todos.querySelector('.bg-clay')).toBeNull();
  });

  it('leaves the search for the chosen tab', async () => {
    const user = userEvent.setup();
    await openPanel();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Home' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps names, roles and ids open', async () => {
    await openPanel();
    expectAccessible();
  });

  it('rests as a pill with a count while something needs the person, and names it', async () => {
    urgent = 3;
    render(<NotchPanel />);
    await act(async () => {});
    const pill = await screen.findByRole('button', { name: 'Open Pewit: 3 need you' });
    expect(pill).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'pill' });
  });

  it('rests as the pill with the lapwing while it is on, and as the plain notch when it is off', async () => {
    mascot = 'calm';
    const { container } = render(<NotchPanel />);
    await act(async () => {});
    expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'pill' });
    expect(container.querySelector('.lapwing')).not.toBeNull();
    // Under a notch the pill stays plain black: no ticks and no middle line (D-128).
    expect(screen.queryByTestId('pill-ticks')).toBeNull();
    expect(container.querySelector('.pill-line')).toBeNull();
    // Nothing needs the person: the label does not count zero things.
    expect(screen.getByRole('button', { name: 'Open Pewit' })).toBeInTheDocument();
  });

  it('keeps every animation paused in the parts that are not shown (the pill closed, the peek strip)', async () => {
    mascot = 'calm';
    const { container } = render(<NotchPanel />);
    await act(async () => {});
    // Pill showing: its row runs; the peek strip is hidden and paused.
    const hidden = container.querySelectorAll('[data-paused]');
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toHaveStyle({ visibility: 'hidden' });
    // The rule that pauses them is in the CSS, for the element and everything inside it.
    expect(css).toMatch(/\[data-paused\] \*::after \{\s*animation-play-state: paused !important;/);
  });

  it('stays the plain notch when nothing is urgent, or when the status is turned off', async () => {
    render(<NotchPanel />);
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Open Pewit' })).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith('notch_set_state', { state: 'pill' });
  });

  it('sizes the shape from the window centre, so a window resize changes nothing drawn', async () => {
    await openPanel();
    const shape = document.querySelector<HTMLElement>('.bg-notch.absolute');
    const clip = shape?.getAttribute('style') ?? '';
    // Percentages of the window, never pixel insets worked out from the window's size.
    expect(clip).toMatch(/clip-path:\s*inset\(0px calc\(50% - [\d.]+px\) calc\(100% - [\d.]+px\)/);
  });

  it('opens on a swipe down over the notch, and closes on a swipe up', async () => {
    const { container } = render(<NotchPanel />);
    await act(async () => {});
    const root = container.firstElementChild as HTMLElement;
    // Natural scrolling: two fingers down is a negative delta.
    await act(async () => {
      fireEvent.wheel(root, { deltaY: -60 });
    });
    await waitFor(() => expect(screen.getByRole('tablist', { name: 'Sections' })).toBeVisible());
    expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'expanded' });
    // A pause ends the gesture; then two fingers up close it.
    await new Promise((resolve) => setTimeout(resolve, 220));
    await act(async () => {
      fireEvent.wheel(root, { deltaY: 60 });
    });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('notch_set_state', { state: 'collapsed' }),
    );
  });

  it('is a floating capsule on a Mac without a notch: a gap above it, round on top, no ears', async () => {
    const floating = { ...layout, hasNotch: false, gap: 6, floatOffset: -40 };
    const first = invoke.getMockImplementation();
    invoke.mockImplementation((command: string, args?: unknown) =>
      command === 'notch_layout'
        ? Promise.resolve(floating)
        : (first?.(command, args) ?? Promise.resolve(null)),
    );
    try {
      const { container } = render(<NotchPanel />);
      await act(async () => {});
      const shape = container.querySelector<HTMLElement>('.bg-notch.absolute');
      expect(shape?.style.top).toBe('6px');
      expect(shape?.style.height).toBe('524px');
      // Round on every corner, not only at the bottom as a notch's.
      expect(shape?.style.clipPath).toMatch(/round 16px\)/);
      const ears = container.querySelectorAll<HTMLElement>(
        'span[aria-hidden="true"].absolute.top-0',
      );
      expect(ears.length).toBe(2);
      for (const ear of ears) expect(ear.style.opacity).toBe('0');
    } finally {
      invoke.mockImplementation(first as never);
    }
  });

  it('is glued to the top edge with ears and cannot be dragged when it is attached on a Mac without a notch (D-137)', async () => {
    mascot = 'calm';
    // The layout Rust makes for an attached notch: no hardware notch, no gap, nothing slid sideways.
    const attached = { ...layout, hasNotch: false, attached: true, gap: 0, floatOffset: 0 };
    const working = {
      kind: 'agent_working',
      id: 's1',
      title: 'pewit',
      spaceId: null,
      date: null,
      time: null,
      agent: 'claude',
    };
    const first = invoke.getMockImplementation();
    invoke.mockImplementation((command: string, args?: unknown) =>
      command === 'notch_layout'
        ? Promise.resolve(attached)
        : command === 'now_list'
          ? Promise.resolve({ rows: [working], more: 0, urgent: 0 })
          : (first?.(command, args) ?? Promise.resolve(null)),
    );
    try {
      const { container } = render(<NotchPanel />);
      const shape = await waitFor(() => {
        const found = container.querySelector<HTMLElement>('.bg-notch.absolute');
        expect(found).not.toBeNull();
        return found as HTMLElement;
      });
      // Glued to the edge, square on top (the ears carry the curve), not a capsule.
      expect(shape.style.top).toBe('0px');
      expect(shape.style.clipPath).toMatch(/round 0px 0px 14px 14px\)/);
      const cover = container.querySelector('button[aria-label]');
      expect(cover?.className).not.toMatch(/cursor-grab/);
      // Nothing hides its middle, so it says what is going on there, as a floating pill does.
      await waitFor(
        () => expect(container.querySelector('.pill-line')).toHaveTextContent('Claude, pewit'),
        { timeout: 5_000 },
      );
    } finally {
      invoke.mockImplementation(first as never);
    }
  }, 10_000);

  it('lets a floating pill say who works over a line of ticks (D-128, D-148)', async () => {
    mascot = 'calm';
    const floating = { ...layout, hasNotch: false, gap: 6, floatOffset: -40 };
    const working = {
      kind: 'agent_working',
      id: 's1',
      title: 'pewit',
      spaceId: null,
      date: null,
      time: null,
      agent: 'claude',
    };
    const first = invoke.getMockImplementation();
    invoke.mockImplementation((command: string, args?: unknown) =>
      command === 'notch_layout'
        ? Promise.resolve(floating)
        : command === 'now_list'
          ? Promise.resolve({ rows: [working], more: 0, urgent: 0 })
          : (first?.(command, args) ?? Promise.resolve(null)),
    );
    try {
      const { container } = render(<NotchPanel />);
      // The bird follows a new state after its 3 s hold; the line and the ticks follow the bird.
      await waitFor(
        () => expect(container.querySelector('.pill-line')).toHaveTextContent('Claude, pewit'),
        { timeout: 5_000 },
      );
      // Nobody reported a limit here, so the ticks are the day.
      expect(screen.getByTestId('pill-ticks')).toHaveAttribute('data-about', 'day');
    } finally {
      invoke.mockImplementation(first as never);
    }
  }, 10_000);

  it('keeps a notch glued to the top with square top corners', async () => {
    const { container } = render(<NotchPanel />);
    await act(async () => {});
    const shape = container.querySelector<HTMLElement>('.bg-notch.absolute');
    expect(shape?.style.top).toBe('0px');
    expect(shape?.style.clipPath).toMatch(/round 0px 0px 14px 14px\)/);
  });

  it('lays the shape out in the open frame in every state, as the window never resizes (D-108)', async () => {
    render(<NotchPanel />);
    await act(async () => {});
    const closed = document.querySelector<HTMLElement>('.bg-notch.absolute');
    expect(closed?.style.width).toBe('640px');
    expect(closed?.style.height).toBe('530px');
    await act(async () => handlers.get('notch://open')?.({ payload: null }));
    const open = document.querySelector<HTMLElement>('.bg-notch.absolute');
    expect(open?.style.width).toBe('640px');
    expect(open?.style.height).toBe('530px');
  });

  describe('the mirror (D-170)', () => {
    /** The tracks that are on. */
    const on = new Set<string>();
    const getUserMedia = vi.fn(() => {
      const track = {
        label: 'FaceTime HD Camera',
        onended: null,
        getSettings: () => ({ deviceId: 'mac' }),
        stop: () => on.delete('mac'),
      };
      on.add('mac');
      return Promise.resolve({ id: 's', getVideoTracks: () => [track], getTracks: () => [track] });
    });
    const real = invoke.getMockImplementation();

    beforeEach(() => {
      on.clear();
      getUserMedia.mockClear();
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia,
          enumerateDevices: () => Promise.resolve([]),
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      });
      invoke.mockImplementation((command, args) =>
        command === 'camera_access'
          ? Promise.resolve('granted')
          : (real?.(command, args) ?? Promise.resolve(null)),
      );
    });
    afterEach(() => {
      Reflect.deleteProperty(navigator, 'mediaDevices');
      invoke.mockImplementation(real as never);
    });

    const look = async () => {
      await openPanel();
      expect(getUserMedia).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Look in the mirror' }));
      await waitFor(() => expect(on.size).toBe(1));
    };

    it('covers the body in the shape of a camera, and gives it back', async () => {
      await look();
      const shape = document.querySelector<HTMLElement>('[style*="clip-path"]');
      // 40 of the header and 640 by 9 / 16.
      expect(shape?.style.clipPath).toContain('calc(100% - 400px)');
      expect(document.querySelector('[inert]')).toContainElement(
        screen.getByRole('tab', { name: 'Home', hidden: true }),
      );
      expectAccessible();
      await userEvent.click(screen.getByRole('button', { name: 'Close the mirror' }));
      expect(on.size).toBe(0);
      expect(document.querySelector('[inert]')).toBeNull();
    });

    it('turns the camera off when the panel closes, and does not start it when it opens again', async () => {
      await look();
      act(() => void window.dispatchEvent(new Event('blur')));
      expect(on.size).toBe(0);
      await act(async () => handlers.get('notch://open')?.({ payload: null }));
      await waitFor(() => expect(screen.getByRole('tab', { name: 'Home' })).toBeVisible());
      expect(screen.queryByRole('region', { name: 'Mirror' })).toBeNull();
      expect(getUserMedia).toHaveBeenCalledOnce();
    });

    it('turns the camera off when the screen is locked or asleep', async () => {
      await look();
      await act(async () => handlers.get('camera://stop')?.({ payload: null }));
      expect(on.size).toBe(0);
      expect(screen.queryByRole('region', { name: 'Mirror' })).toBeNull();
    });

    it('makes room for the search', async () => {
      await look();
      await userEvent.click(screen.getByRole('button', { name: 'Search' }));
      expect(on.size).toBe(0);
      expect(screen.queryByRole('region', { name: 'Mirror' })).toBeNull();
    });
  });

  it('says how long the screen is being recorded, with Stop and nothing that opens the panel', async () => {
    render(<NotchPanel />);
    await act(async () => {});
    const now = { ms: 4200, maxMs: 30_000, finishing: false };
    await act(async () => handlers.get('record://state')?.({ payload: now }));
    expect(screen.getByTestId('record-strip')).toHaveTextContent('0:04 / 0:30');
    expect(screen.queryByRole('button', { name: /^Open Pewit/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
    expect(invoke).toHaveBeenCalledWith('record_end', { keep: true });
    const finishing = { ...now, finishing: true };
    await act(async () => handlers.get('record://state')?.({ payload: finishing }));
    expect(screen.getByTestId('record-strip')).toHaveTextContent('Saving…');
    await act(async () => handlers.get('record://state')?.({ payload: null }));
    expect(screen.queryByTestId('record-strip')).toBeNull();
  });
});
