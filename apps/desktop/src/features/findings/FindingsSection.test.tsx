import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { ItemsChanged } from '@/lib/ipc/data';
import type { Finding, FindingsApi, Project } from '@/lib/ipc/findings';
import { expectAccessible } from '@/test/a11y';
import { aMessage, aFinding, aFindingsApi, aPicture, aProject, aSpace } from '@/test/findings';
import { markExplainerSeen } from '@/features/share/explainer';
import { FindingsSection } from './FindingsSection';
import { useShares } from '@/features/share/useShares';
import type { Share, ShareApi } from '@/lib/ipc/share';
import { MAX_FILES, useFindings, type FindingsState } from './useFindings';

function makeApi(findings: Finding[], projects: Project[] = [aProject('p1', 'New checkout')]) {
  let changed: (change: ItemsChanged) => void = () => {};
  const api = aFindingsApi({
    any: vi.fn(() => Promise.resolve(findings.length > 0)),
    list: vi.fn(() => Promise.resolve(findings)),
    projects: vi.fn(() => Promise.resolve(projects)),
    onChanged: vi.fn((callback: (change: ItemsChanged) => void) => {
      changed = callback;
      return Promise.resolve(() => {});
    }),
  });
  return { api, emit: (change: ItemsChanged) => changed(change) };
}

/** Links of findings: what the tab reads and does with them. */
function sharesApi(list: Share[] = []) {
  return {
    list: vi.fn(() => Promise.resolve(list)),
    enabled: vi.fn(() => Promise.resolve(true)),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
    findingsOffer: vi.fn(() =>
      Promise.resolve({ findings: 1, pictures: 0, recordings: 0, places: false, problem: null }),
    ),
    update: vi.fn((id: string) => Promise.resolve(aLink({ id }))),
    copyLink: vi.fn(() => Promise.resolve(true)),
  };
}
const aLink = (over: Partial<Share> = {}): Share => ({
  ...{ id: 's1', kind: 'project', itemId: 'p1', title: 'New checkout', state: 'active' },
  ...{ expiresAt: Date.now() + 30 * 86_400_000, createdAt: 1, updatedAt: 1, changed: false },
  ...{
    docs: 0,
    items: 1,
    autoSync: false,
    sync: 'off',
    answers: true,
    writing: false,
    untilDone: true,
  },
  ...{ waiting: false, uncovered: false },
  ...over,
});
const noLinks = sharesApi();

function Harness({
  api,
  active = true,
  links = noLinks,
  over = {},
}: {
  api: FindingsApi;
  active?: boolean;
  links?: ReturnType<typeof sharesApi>;
  over?: Partial<FindingsState>;
}) {
  const shares = useShares(links as unknown as ShareApi);
  const state = { ...useFindings(api, 'work', active), ...over };
  return (
    <>
      <output data-testid="any">{String(state.any)}</output>
      {active && (
        <FindingsSection
          state={state}
          space={{ id: 'work', name: 'Work' }}
          spaces={[aSpace('work', 'Work'), aSpace('home', 'Home')]}
          shares={shares}
        />
      )}
    </>
  );
}

const png = (name = 'a.png') => new File([new Uint8Array([1])], name, { type: 'image/png' });
const menuOf = async (title: string, item: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `More for “${title}”` }));
  await userEvent.click(screen.getByRole('menuitem', { name: item }));
};

describe('the Findings tab', () => {
  beforeEach(() => i18n.changeLanguage('en'));

  it('shares a project from its head and everything from the top', async () => {
    markExplainerSeen();
    const { api } = makeApi([aFinding({ projectId: 'p1' })]);
    const links = sharesApi();
    render(<Harness api={api} links={links} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Share findings of New checkout' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'Share this project…' }));
    await waitFor(() => expect(links.findingsOffer).toHaveBeenCalledWith('project', 'p1'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Share findings of Work' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Share all findings here…' }));
    await waitFor(() => expect(links.findingsOffer).toHaveBeenCalledWith('findings', 'work'));
  });

  it('offers Update link while a link still shows what was covered', async () => {
    const { api } = makeApi([aFinding({ projectId: 'p1' })]);
    const links = sharesApi([aLink({ uncovered: true })]);
    render(<Harness api={api} links={links} />);
    expect(await screen.findByText('Covers not in the link yet: New checkout')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update link' }));
    expect(links.update).toHaveBeenCalledWith('s1');
    await waitFor(() => expect(screen.queryByText(/Covers not in the link yet/)).toBeNull());
  });

  it('groups by project and moves between the views', async () => {
    const { api } = makeApi([
      aFinding({ id: '1', projectId: 'p1', title: 'Open one', pictures: [aPicture()] }),
      aFinding({ id: '2', title: 'Fixed one', state: 'fixed' }),
      aFinding({ id: '3', title: 'Done one', state: 'done' }),
      aFinding({ id: '4', title: '', state: 'draft' }),
    ]);
    const { container } = render(<Harness api={api} />);
    expect(await screen.findByRole('heading', { name: 'New checkout' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Drafts' })).toBeInTheDocument();
    expect(screen.queryByText('Fixed one')).toBeNull();
    await expectAccessible(container);
    await userEvent.click(screen.getByRole('button', { name: 'Ready to check, 1' }));
    expect(screen.getByText('Fixed one')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done, 1' }));
    expect(screen.getByText('Done one')).toBeInTheDocument();
  });

  it('reads the list only while it is shown, but always knows whether there is any', async () => {
    const { api, emit } = makeApi([aFinding()]);
    render(<Harness api={api} active={false} />);
    await waitFor(() => expect(screen.getByTestId('any')).toHaveTextContent('true'));
    expect(api.list).not.toHaveBeenCalled();
    act(() => emit({ entity: 'todo', ids: [] }));
    act(() => emit({ entity: 'finding', ids: [] }));
    await waitFor(() => expect(api.any).toHaveBeenCalledTimes(2));
  });

  it('offers only the steps the state allows', async () => {
    const { api } = makeApi([aFinding({ id: '1', title: 'One', state: 'fixed' })]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ready to check, 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'More for “One”' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit',
      'Done',
      'Still wrong',
      'Take back “fixed”',
      'Copy for an AI agent',
      'Delete',
    ]);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Still wrong' }));
    expect(api.act).toHaveBeenCalledWith('1', { do: 'return', note: '' });
  });

  it('opens the page a finding was seen on, when it is a web address', async () => {
    const { api } = makeApi([
      aFinding({ id: '1', title: 'One', address: 'https://shop.test/cart' }),
      aFinding({ id: '2', title: 'Two', address: 'the second screen' }),
    ]);
    render(<Harness api={api} />);
    expect(await screen.findByText(/shop\.test\/cart/)).toBeInTheDocument();
    await menuOf('One', 'Open the page');
    expect(api.openPage).toHaveBeenCalledWith('https://shop.test/cart');
    await userEvent.click(screen.getByRole('button', { name: 'More for “Two”' }));
    expect(screen.queryByRole('menuitem', { name: 'Open the page' })).toBeNull();
  });

  it('marks as urgent from the menu, and says so in words', async () => {
    const { api } = makeApi([
      aFinding({ id: '1', title: 'One' }),
      aFinding({ id: '2', title: 'Two', urgent: true }),
      aFinding({ id: '3', title: 'Three', urgent: true, state: 'done' }),
    ]);
    const { container } = render(<Harness api={api} />);
    expect(await screen.findByRole('button', { name: 'Open the finding “Two”, urgent' })).toBe(
      screen.getAllByRole('button', { name: /^Open the finding/ })[0],
    );
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    await expectAccessible(container);
    const toggle = async (title: string) => {
      await userEvent.click(screen.getByRole('button', { name: `More for “${title}”` }));
      await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Urgent' }));
    };
    await toggle('One');
    expect(api.setUrgent).toHaveBeenLastCalledWith('1', true);
    await toggle('Two');
    expect(api.setUrgent).toHaveBeenLastCalledWith('2', false);
    await userEvent.click(screen.getByRole('button', { name: 'Done, 1' }));
    expect(screen.queryByText('Urgent')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'More for “Three”' }));
    expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
  });

  it('copies the summary of a project with its live link, whatever the list shows', async () => {
    const { api } = makeApi([
      aFinding({ id: '1', projectId: 'p1' }),
      aFinding({ id: '2', projectId: 'p1', state: 'done' }),
      aFinding({ id: '3', state: 'done' }),
    ]);
    render(<Harness api={api} links={sharesApi([aLink()])} />);
    await screen.findByText('Shared');
    const summary = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'More for New checkout' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Copy summary' }));
    };
    await summary();
    expect(await screen.findByText('Summary copied, with the link')).toBeInTheDocument();
    expect(api.copyWithLink).toHaveBeenCalledWith('s1', 'New checkout: 1 of 2 done');
    expect(api.copy).not.toHaveBeenCalled();
    // The link ended a moment ago: the words are still worth having.
    api.copyWithLink.mockRejectedValueOnce({ code: 'not_found', entity: 'share' });
    await summary();
    expect(await screen.findByText('Summary copied')).toBeInTheDocument();
    expect(api.copy).toHaveBeenCalledWith('New checkout: 1 of 2 done');
  });

  it('copies the summary of the Space, without a link that ended or is a project’s', async () => {
    const { api } = makeApi([aFinding({ id: '1', projectId: 'p1', urgent: true })]);
    const links = sharesApi([
      aLink(),
      aLink({ id: 's2', kind: 'findings', itemId: 'work', state: 'expired' }),
    ]);
    render(<Harness api={api} links={links} />);
    await screen.findByText('Shared');
    await userEvent.click(screen.getByRole('button', { name: 'Copy summary of Work' }));
    expect(await screen.findByText('Summary copied')).toBeInTheDocument();
    expect(api.copyWithLink).not.toHaveBeenCalled();
    expect(api.copy).toHaveBeenCalledWith(
      'Work: 0 of 1 done, 1 urgent\n\nUrgent:\n- The total is wrong (New checkout)',
    );
  });

  it('deletes with a way back', async () => {
    const { api } = makeApi([aFinding({ title: 'One' })]);
    render(<Harness api={api} />);
    await menuOf('One', 'Delete');
    expect(api.remove).toHaveBeenCalledWith('f1');
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(api.restore).toHaveBeenCalledWith('f1');
  });

  it('asks before a project is deleted, and renames it in place', async () => {
    const { api } = makeApi([aFinding({ projectId: 'p1' })]);
    render(<Harness api={api} />);
    const more = () => screen.findByRole('button', { name: 'More for New checkout' });
    await userEvent.click(await more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const field = screen.getByRole('textbox', { name: 'Name of the project' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Checkout 2{Enter}');
    expect(api.renameProject).toHaveBeenCalledWith('p1', 'Checkout 2');
    await userEvent.click(await more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete project' }));
    expect(api.removeProject).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByText(/Its findings stay/).parentElement as HTMLElement).getByRole(
        'button',
        { name: 'Delete project' },
      ),
    );
    expect(api.removeProject).toHaveBeenCalledWith('p1');
  });

  it('copies the whole project for an agent, also what is not on the screen yet', async () => {
    const many = Array.from({ length: 70 }, (_, at) =>
      aFinding({ id: `f${at}`, projectId: 'p1', title: `Number ${at}` }),
    );
    const { api } = makeApi(many);
    render(<Harness api={api} />);
    await screen.findByText('Number 0');
    expect(screen.queryByText('Number 69')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'More for New checkout' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy for an AI agent' }));
    expect(await screen.findByText('70 findings copied')).toBeInTheDocument();
    expect(api.copy).toHaveBeenCalledWith(expect.stringContaining('70. [Issue] Number 69'));
    await userEvent.type(screen.getByRole('searchbox'), 'number 69');
    expect(await screen.findByText('Number 69')).toBeInTheDocument();
  });

  it('opens the card of one added picture, and makes drafts of several', async () => {
    const { api } = makeApi([]);
    const { container } = render(<Harness api={api} />);
    await screen.findByText(/See something odd/);
    const file = container.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(file, { target: { files: [png()] } });
    await waitFor(() => expect(api.openCard).toHaveBeenCalledWith('new'));
    fireEvent.drop(screen.getByText(/See something odd/), {
      dataTransfer: { files: [png(), png('b.png'), new File(['x'], 'x.txt')], types: ['Files'] },
    });
    await waitFor(() => expect(api.addPicture).toHaveBeenCalledTimes(3));
    expect(api.openCard).toHaveBeenCalledTimes(1);
  });

  it('takes a pasted picture, says what cannot be opened, and stops at the limit', async () => {
    const { api } = makeApi([]);
    render(<Harness api={api} />);
    await screen.findByText(/See something odd/);
    api.addPicture.mockRejectedValueOnce({ code: 'invalid', field: 'picture', reason: 'invalid' });
    fireEvent.paste(document.body, { clipboardData: { files: [png()] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('not a picture Pewit can open');
    fireEvent.paste(document.body, {
      clipboardData: { files: Array.from({ length: MAX_FILES + 3 }, () => png()) },
    });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Up to 20'));
    expect(api.addPicture).toHaveBeenCalledTimes(1 + MAX_FILES);
  });

  it('takes a picture of the screen, or starts without one', async () => {
    const { api } = makeApi([]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'New finding' }));
    expect(api.capture).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Write without a picture' }));
    expect(api.openCard).toHaveBeenCalledWith();
  });

  it('marks the finding a message led to, also one further down, until it was seen', async () => {
    const many = Array.from({ length: 60 }, (_, at) =>
      aFinding({ id: `f${at}`, title: `Finding ${at}`, projectId: 'p1' }),
    );
    const { api } = makeApi(many);
    const seen = vi.fn();
    const spotted = (spot: string | null) => ({ spot, setSpot: seen });
    const { rerender } = render(<Harness api={api} over={spotted(null)} />);
    await screen.findByText('Finding 0');
    expect(screen.queryByText('Finding 59')).toBeNull();
    vi.useFakeTimers();
    rerender(<Harness api={api} over={spotted('f59')} />);
    expect(screen.getByText('Finding 59').closest('li')).toHaveAttribute('data-spot', 'true');
    expect(screen.getByText('Finding 0').closest('li')).not.toHaveAttribute('data-spot');
    act(() => vi.advanceTimersByTime(4000));
    vi.useRealTimers();
    expect(seen).toHaveBeenCalledWith(null);
  });

  describe('what developers wrote', () => {
    const asked = (over: Partial<Finding> = {}) =>
      aFinding({ projectId: 'p1', waiting: true, talk: [aMessage()], ...over });
    const reply = () => screen.findByRole('button', { name: 'Reply on “The total is wrong”' });
    const field = () => screen.getByRole('textbox', { name: 'Your reply' });
    beforeEach(() => localStorage.clear());

    it('waits on top with who asked and what, and Enter sends a reply', async () => {
      const { api } = makeApi([aFinding({ id: 'f2', title: 'Other', projectId: 'p1' }), asked()]);
      const { container } = render(<Harness api={api} />);
      expect((await screen.findAllByRole('heading', { level: 3 }))[0]).toHaveTextContent(
        'Waiting for your answer',
      );
      expect(screen.getByText('Dina asks')).toBeInTheDocument();
      expect(screen.getByText('Which card?')).toBeInTheDocument();
      expect(screen.getByText(/^New checkout · Issue/)).toBeInTheDocument();
      await expectAccessible(container);
      await userEvent.click(await reply());
      expect(field()).toHaveFocus();
      await userEvent.type(field(), 'Visa{Enter}');
      expect(api.reply).toHaveBeenCalledWith('f1', 'Visa');
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Your reply' })).toBeNull());
      expect(localStorage).toHaveLength(0);
    });

    it('keeps a reply that could not be sent, also when the panel closed, and refuses a long one', async () => {
      const { api } = makeApi([asked()]);
      api.reply.mockRejectedValueOnce({ code: 'storage' });
      const first = render(<Harness api={api} />);
      await userEvent.click(await reply());
      await userEvent.type(field(), 'Visa{Enter}');
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(field()).toHaveValue('Visa');
      first.unmount();
      render(<Harness api={api} />);
      expect(await screen.findByRole('textbox', { name: 'Your reply' })).toHaveValue('Visa');
      fireEvent.change(field(), { target: { value: 'x'.repeat(401) } });
      expect(screen.getByText('1 too many')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
      await userEvent.type(field(), '{Enter}');
      expect(api.reply).toHaveBeenCalledTimes(1);
      await userEvent.type(field(), '{Escape}');
      expect(await reply()).toBeInTheDocument();
      expect(localStorage).toHaveLength(0);
    });

    it('makes one done that is meant to be like this, and counts messages elsewhere', async () => {
      const { api } = makeApi([
        asked({ talk: [aMessage({ kind: 'intended', by: '', text: 'By design' })] }),
        aFinding({ id: 'f2', title: 'Other', talk: [aMessage(), aMessage({ id: 'm2' })] }),
      ]);
      render(<Harness api={api} />);
      expect(await screen.findByText('Somebody says it’s meant to be like this')).toBeVisible();
      expect(screen.getByText(/2 messages/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'OK, done: “The total is wrong”' }));
      expect(api.act).toHaveBeenCalledWith('f1', { do: 'close' });
    });
  });
});
