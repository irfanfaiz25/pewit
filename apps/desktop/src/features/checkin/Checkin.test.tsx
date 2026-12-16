import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Checkin, DataApi, Draft } from '@/lib/ipc/data';
import { CheckinBanner } from './CheckinBanner';
import { CheckinCard } from './CheckinCard';
import { CheckinSection } from './CheckinSection';
import { useCheckins, type CheckinsState } from './useCheckins';

const draft: Draft = {
  done: ['Ship beta'],
  plan: ['Write docs'],
  blockers: [],
  notes: '',
};

const checkin = (overrides: Partial<Checkin> = {}): Checkin => ({
  id: 'c1',
  templateId: 't1',
  templateName: 'Daily standup',
  format: 'markdown',
  sections: ['done', 'plan', 'blockers', 'notes'],
  saved: false,
  periodStart: 0,
  periodEnd: 1,
  late: false,
  draft,
  body: '',
  createdAt: 1,
  savedAt: null,
  ...overrides,
});

function state(overrides: Partial<CheckinsState> = {}): CheckinsState {
  return {
    pending: [],
    history: [],
    templates: [],
    error: null,
    start: vi.fn(() => Promise.resolve(true)),
    saveDraft: vi.fn(() => Promise.resolve(true)),
    textOf: vi.fn(() => Promise.resolve('## Done\n- Ship beta')),
    finish: vi.fn(() => Promise.resolve(true)),
    discard: vi.fn(() => Promise.resolve(true)),
    dismissError: vi.fn(),
    ...overrides,
  };
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

describe('CheckinCard', () => {
  it('copies the edited draft in the chosen format', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const checkins = state();
    render(<CheckinCard checkin={checkin()} checkins={checkins} />);

    const done = screen.getByRole('textbox', { name: 'Done' });
    expect(done).toHaveValue('Ship beta');
    await userEvent.type(done, '{Enter}Fix bug');
    await userEvent.click(screen.getByRole('button', { name: 'Slack' }));
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('## Done\n- Ship beta'));
    expect(checkins.textOf).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ done: ['Ship beta', 'Fix bug'] }),
      'slack',
    );
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('says so when the clipboard refuses', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(() => Promise.reject(new Error('no'))) },
      configurable: true,
    });
    render(<CheckinCard checkin={checkin()} checkins={state()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText(/Could not copy/)).toBeInTheDocument();
  });

  it('saves the edited draft and can discard it', async () => {
    const checkins = state();
    render(<CheckinCard checkin={checkin({ late: true })} checkins={checkins} />);
    expect(screen.getByText('made late')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Notes' }), 'Out Friday');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(checkins.finish).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ notes: 'Out Friday' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(checkins.discard).toHaveBeenCalledWith('c1');
  });
});

describe('CheckinSection and banner', () => {
  it('asks to make a template in Settings when there is none', async () => {
    const openSettings = vi.fn();
    render(<CheckinSection checkins={state()} onOpenSettings={openSettings} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Settings' }));
    expect(openSettings).toHaveBeenCalled();
  });

  it('starts a check-in now and lists the history', async () => {
    const checkins = state({
      templates: [
        {
          id: 't1',
          name: 'Daily standup',
          days: 15,
          time: '09:00',
          spaceIds: [],
          sections: ['done'],
          format: 'markdown',
          enabled: true,
        },
      ],
      history: [checkin({ id: 'h1', saved: true, savedAt: 0, body: '## Done\n- Old' })],
    });
    render(<CheckinSection checkins={checkins} onOpenSettings={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Check in now: Daily standup' }));
    expect(checkins.start).toHaveBeenCalledWith('t1');
    expect(screen.getByRole('list', { name: 'History' })).toBeInTheDocument();
    expect(screen.getByText(/- Old/)).toBeInTheDocument();
  });

  it('the banner shows only while a draft waits and opens the tab', async () => {
    const open = vi.fn();
    const { rerender } = render(<CheckinBanner checkins={state()} onOpen={open} />);
    expect(screen.queryByRole('status')).toBeNull();
    rerender(<CheckinBanner checkins={state({ pending: [checkin()] })} onOpen={open} />);
    expect(screen.getByText('Daily standup is ready')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(open).toHaveBeenCalled();
  });
});

describe('useCheckins', () => {
  function fakeApi(overrides: Partial<DataApi> = {}) {
    let emit: () => void = () => undefined;
    const api = {
      checkinsOverview: vi.fn(() => Promise.resolve({ pending: [], history: [] })),
      checkinTemplatesList: vi.fn(() => Promise.resolve([])),
      checkinsUpdateDraft: vi.fn(() => Promise.resolve(checkin())),
      checkinsRender: vi.fn(() => Promise.resolve('text')),
      checkinsSave: vi.fn(() => Promise.resolve(checkin({ saved: true }))),
      onChanged: vi.fn((callback: () => void) => {
        emit = callback;
        return Promise.resolve(() => undefined);
      }),
      ...overrides,
    } as unknown as DataApi;
    return { api, emit: () => emit() };
  }

  it('stores the draft before it renders or saves it, with the language of the app', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useCheckins(api, 'id'));
    await waitFor(() => expect(api.checkinsOverview).toHaveBeenCalled());
    let text: string | null = null;
    await act(async () => {
      text = await result.current.textOf('c1', draft, 'text');
    });
    expect(text).toBe('text');
    expect(api.checkinsRender).toHaveBeenCalledWith('c1', 'id', 'text');
    await act(async () => {
      await result.current.finish('c1', draft);
    });
    expect(api.checkinsSave).toHaveBeenCalledWith('c1', 'id');
    expect(api.checkinsUpdateDraft).toHaveBeenCalledTimes(2);
  });

  it('keeps the error and returns null when the backend refuses', async () => {
    const { api } = fakeApi({
      checkinsUpdateDraft: vi.fn(() => Promise.reject({ code: 'not_found', entity: 'checkin' })),
    });
    const { result } = renderHook(() => useCheckins(api, 'en'));
    let text: string | null = 'x';
    await act(async () => {
      text = await result.current.textOf('c1', draft);
    });
    expect(text).toBeNull();
    expect(result.current.error).toEqual({ code: 'not_found', entity: 'checkin' });
  });

  it('reloads when something changes', async () => {
    const { api, emit } = fakeApi();
    renderHook(() => useCheckins(api, 'en'));
    await waitFor(() => expect(api.checkinsOverview).toHaveBeenCalledTimes(1));
    act(() => emit());
    await waitFor(() => expect(api.checkinsOverview).toHaveBeenCalledTimes(2));
  });
});
