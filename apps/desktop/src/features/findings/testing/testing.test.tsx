import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useShares } from '@/features/share/useShares';
import i18n from '@/lib/i18n';
import type { ItemsChanged } from '@/lib/ipc/data';
import type { Finding, FindingsApi, TestingSession } from '@/lib/ipc/findings';
import type { ShareApi } from '@/lib/ipc/share';
import { expectAccessible } from '@/test/a11y';
import { aFinding, aFindingsApi, aProject, aSession, aSpace } from '@/test/findings';
import { FindingsSection } from '../FindingsSection';
import { useFindings } from '../useFindings';

// The testing session in the tab (21I, D-190), against one that lives in memory and changes as Pewit changes it.

const SPACES = [aSpace('work', 'Work'), aSpace('home', 'Home')];
const PROJECTS = [aProject('p1', 'New checkout'), aProject('p2', 'Search')];

function setup(findings: Finding[], start: TestingSession | null = null) {
  let session = start;
  let changed: (change: ItemsChanged) => void = () => {};
  const put = (next: TestingSession | null) => {
    session = next;
    changed({ entity: 'finding', ids: [] });
    return Promise.resolve(next);
  };
  const api = aFindingsApi({
    list: vi.fn(() => Promise.resolve(findings)),
    projects: vi.fn(() => Promise.resolve(PROJECTS)),
    testing: vi.fn(() => Promise.resolve(session)),
    startTesting: vi.fn<FindingsApi['startTesting']>((spaceId, projectId) => {
      const projectName = PROJECTS.find((one) => one.id === projectId)?.name ?? null;
      const started = aSession({ spaceId, projectId, projectName, findings: 0 });
      void put(started);
      return Promise.resolve(started);
    }),
    finishTesting: vi.fn(() => put(session && { ...session, endedAt: 5 })),
    closeTesting: vi.fn(async () => void (await put(null))),
    onChanged: vi.fn((callback: (change: ItemsChanged) => void) => {
      changed = callback;
      return Promise.resolve(() => {});
    }),
  });
  const shares = {
    list: vi.fn(() => Promise.resolve([])),
    enabled: vi.fn(() => Promise.resolve(true)),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  } as unknown as ShareApi;
  function Harness() {
    const state = useFindings(api, 'work', true);
    return (
      <FindingsSection
        state={state}
        space={{ id: 'work', name: 'Work' }}
        spaces={SPACES}
        shares={useShares(shares)}
      />
    );
  }
  return { ...render(<Harness />), api, put: (next: TestingSession) => act(() => put(next)) };
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

describe('a testing session in the tab', () => {
  it('starts with the keyboard in the project of the newest finding', async () => {
    const user = userEvent.setup();
    const { api, container } = setup([aFinding({ projectId: 'p2' })]);
    (await button('Start testing')).focus();
    await user.keyboard('{Enter}');
    expect(await button('Start')).toHaveFocus();
    expect(await button('Where it goes: Work, Search')).toBeVisible();
    await expectAccessible(container);
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Testing Search')).toBeVisible();
    expect(api.startTesting).toHaveBeenCalledExactlyOnceWith('work', 'p2');
    expect(await button('New finding')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Start testing' })).toBeNull();
  });

  it('takes another project, or a new one, and Enter still starts', async () => {
    const user = userEvent.setup();
    const { api } = setup([]);
    await user.click(await button('Start testing'));
    await user.click(await button('Where it goes: Work, No project'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'New checkout' }));
    expect(await button('Where it goes: Work, New checkout')).toBeVisible();
    expect(await button('Start')).toHaveFocus();

    await user.click(await button('Where it goes: Work, New checkout'));
    await user.click(await screen.findByRole('menuitem', { name: 'New project…' }));
    await user.keyboard('Garden{Enter}');
    await waitFor(async () => expect(await button('Start')).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(api.createProject).toHaveBeenCalledWith('work', 'Garden');
    await waitFor(() => expect(api.startTesting).toHaveBeenCalledWith('work', 'p9'));
  });

  it('Esc gives up one thing at a time, and the panel does not hear it', async () => {
    const user = userEvent.setup();
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    const { api } = setup([]);
    await user.click(await button('Start testing'));
    await user.click(await button('Where it goes: Work, No project'));
    await user.click(await screen.findByRole('menuitem', { name: 'New project…' }));
    await user.keyboard('{Escape}');
    expect(await button('Where it goes: Work, No project')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    expect(await button('New finding')).toHaveFocus();
    expect(heard).not.toHaveBeenCalled();
    expect(api.startTesting).not.toHaveBeenCalled();
    window.removeEventListener('keydown', heard);
  });

  it('says why it could not start, and stays', async () => {
    const user = userEvent.setup();
    const { api } = setup([]);
    api.startTesting.mockRejectedValueOnce({ code: 'not_found', entity: 'space' });
    await user.click(await button('Start testing'));
    await user.click(await button('Start'));
    expect(await screen.findByRole('alert')).not.toBeEmptyDOMElement();
    expect(await button('Start')).toBeEnabled();
  });

  it('counts while it is on, and ends with what it found', async () => {
    const user = userEvent.setup();
    const all = [
      aFinding({ id: 'a', projectId: 'p1', title: 'No total', urgent: true }),
      aFinding({ id: 'b', projectId: 'p1', state: 'done' }),
      aFinding({ id: 'c', projectId: 'p2' }),
    ];
    const { api, container, put } = setup(all, aSession({ findings: 1 }));
    expect(await screen.findByText('Testing New checkout, 1')).toBeVisible();
    await put(aSession({ findings: 2, urgent: 1, drafts: 1 }));
    expect(await screen.findByText('Testing New checkout, 2')).toBeVisible();
    await user.click(await button('Finish'));
    expect(
      await screen.findByText(
        'Finished testing New checkout: 2 findings, 1 urgent, 1 draft to finish',
      ),
    ).toBeVisible();
    await expectAccessible(container);
    expect(await button('Start testing')).toBeVisible();

    await user.click(await button('Copy summary'));
    await waitFor(() =>
      expect(api.copy).toHaveBeenCalledWith(
        'New checkout: 1 of 2 done, 1 urgent\n\nUrgent:\n- No total',
      ),
    );
    await user.click(await button('Close'));
    await waitFor(() => expect(screen.queryByText(/Finished testing/)).toBeNull());
  });

  it('names its Space when another one is on show, and copies from there', async () => {
    const user = userEvent.setup();
    const over = aSession({
      ...{ spaceId: 'home', spaceName: 'Home', endedAt: 5 },
      ...{ findings: 1, urgent: 0, drafts: 0 },
    });
    const { api } = setup([], over);
    expect(
      await screen.findByText('Finished testing Home / New checkout: 1 finding'),
    ).toBeVisible();
    await user.click(await button('Copy summary'));
    await waitFor(() => expect(api.list).toHaveBeenCalledWith('home'));
  });

  it('offers no link or summary of drafts alone', async () => {
    setup([], aSession({ endedAt: 5, findings: 0, urgent: 0, drafts: 2 }));
    expect(
      await screen.findByText('Finished testing New checkout: 2 drafts to finish'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Copy summary' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Share findings of New checkout' })).toBeNull();
  });

  it('shows the list though the session cannot be read', async () => {
    const { api } = setup([aFinding()]);
    api.testing.mockRejectedValue(new Error('no'));
    expect(await screen.findByText('The total is wrong')).toBeVisible();
  });
});
