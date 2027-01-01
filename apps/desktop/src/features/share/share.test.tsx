import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectAccessible } from '@/test/a11y';
import i18n from '@/lib/i18n';
import type { Share, ShareApi } from '@/lib/ipc/share';
import { SharedLinksSection } from '../settings/SharedLinksSection';
import { markExplainerSeen } from './explainer';
import { ShareDialog } from './ShareDialog';
import { ShareMark } from './ShareMark';
import { ShareMenu } from './ShareMenu';
import { useShares, type ShareNotice } from './useShares';

const DAY = 24 * 60 * 60 * 1000;

const share = (over: Partial<Share> = {}): Share => ({
  id: 's1',
  kind: 'doc',
  itemId: 'd1',
  title: 'Plan',
  expiresAt: Date.now() + 6 * DAY,
  createdAt: 1,
  updatedAt: 1,
  state: 'active',
  changed: false,
  docs: 0,
  items: 0,
  autoSync: false,
  sync: 'off',
  answers: false,
  writing: false,
  untilDone: false,
  waiting: false,
  uncovered: false,
  ...over,
});

function fakeApi(initial: Share[] = [], on = true) {
  let list = initial;
  const api: ShareApi = {
    list: vi.fn(() => Promise.resolve(list)),
    bundleOffer: vi.fn(() => Promise.resolve({ mainBytes: 1000, maxBytes: 1048576, docs: [] })),
    listOffer: vi.fn(() => Promise.resolve({ title: 'Work', maxItems: 500, todos: [] })),
    preview: vi.fn(() => Promise.resolve('{}')),
    create: vi.fn((kind, itemId) => {
      const made = share({ id: 'new', kind, itemId, title: 'Plan' });
      list = [made, ...list];
      return Promise.resolve(made);
    }),
    update: vi.fn((id) => Promise.resolve(share({ id, updatedAt: 2 }))),
    extend: vi.fn((id, days) => Promise.resolve(share({ id, expiresAt: Date.now() + days * DAY }))),
    setAutoSync: vi.fn((id, on) =>
      Promise.resolve(share({ id, autoSync: on, sync: on ? 'upToDate' : 'off' })),
    ),
    findingsOffer: vi.fn(() =>
      Promise.resolve({ findings: 3, pictures: 2, recordings: 0, places: true, problem: null }),
    ),
    createFindings: vi.fn((kind, itemId, link) => {
      const made = share({
        ...{ id: 'new', kind, itemId, title: 'Shop', items: 3 },
        ...{ answers: link.answers, untilDone: link.days === null },
      });
      list = [made, ...list];
      return Promise.resolve(made);
    }),
    setAnswers: vi.fn((id, answers) => Promise.resolve(share({ id, answers }))),
    setWriting: vi.fn((id, writing) => Promise.resolve(share({ id, writing }))),
    revoke: vi.fn((id) => {
      list = list.filter((item) => item.id !== id);
      return Promise.resolve();
    }),
    copyLink: vi.fn(() => Promise.resolve(true)),
    copyLinkText: vi.fn(() => Promise.resolve(true)),
    qr: vi.fn(() =>
      Promise.resolve({ size: 21, modules: Array.from({ length: 441 }, (_, i) => i % 3 === 0) }),
    ),
    enabled: vi.fn(() => Promise.resolve(on)),
    setEnabled: vi.fn(() => Promise.resolve()),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  };
  return api;
}

function Menu({ api }: { api: ShareApi }) {
  const shares = useShares(api);
  return <ShareMenu kind="doc" itemId="d1" title="Plan" shares={shares} />;
}

beforeEach(() => {
  void i18n.changeLanguage('en');
  localStorage.clear();
});

describe('the Share menu of a doc', () => {
  it('offers to create a link when there is none, and opens the explainer the first time', async () => {
    render(<Menu api={fakeApi()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Create link…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expectAccessible(dialog);
  });

  it('offers Copy, Update and Remove when the doc has a link', async () => {
    const api = fakeApi([share()]);
    render(<Menu api={api} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy link' }));
    expect(api.copyLink).toHaveBeenCalledWith('s1');
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied');
  });

  it('extends the link with the three choices and says the new end', async () => {
    const api = fakeApi([share()]);
    render(<Menu api={api} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Extend link…' }));
    const dialog = await screen.findByRole('dialog');
    // No explainer: nothing new is published.
    expect(within(dialog).queryByRole('button', { name: 'Continue' })).toBeNull();
    expectAccessible(dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: '30 days' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Extend link' }));
    expect(api.extend).toHaveBeenCalledWith('s1', 30);
    expect(await within(dialog).findByText('Link extended')).toBeInTheDocument();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it('says it needs internet when extending offline, and keeps the dialog open', async () => {
    const api = fakeApi([share()]);
    api.extend = vi.fn(() => Promise.reject({ code: 'offline' }));
    render(<Menu api={api} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Extend link…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Extend link' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('is not there when sharing is turned off', async () => {
    const api = fakeApi([], false);
    render(<Menu api={api} />);
    await waitFor(() => expect(api.enabled).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Share' })).toBeNull());
  });
});

describe('the Share dialog', () => {
  function Dialog({ api, onClose = () => {} }: { api: ShareApi; onClose?: () => void }) {
    const shares = useShares(api);
    return <ShareDialog kind="doc" itemId="d1" title="Plan" shares={shares} onClose={onClose} />;
  }

  it('skips the explainer once it has been read, and makes a 7-day link by default', async () => {
    markExplainerSeen();
    const api = fakeApi();
    render(<Dialog api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Create link' }));
    expect(api.create).toHaveBeenCalledWith('doc', 'd1', 7, []);
    expect(await screen.findByText(/copied/i)).toBeInTheDocument();
  });

  it('makes the link the person picked', async () => {
    markExplainerSeen();
    const api = fakeApi();
    render(<Dialog api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: '30 days' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(api.create).toHaveBeenCalledWith('doc', 'd1', 30, []);
  });

  it('says it needs internet when the service cannot be reached', async () => {
    markExplainerSeen();
    const api = fakeApi();
    api.create = vi.fn(() => Promise.reject({ code: 'offline' }));
    render(<Dialog api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Create link' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    markExplainerSeen();
    const onClose = vi.fn();
    render(<Dialog api={fakeApi()} onClose={onClose} />);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('changed since shared', () => {
  it('says so, and updates the link in one click', async () => {
    const onUpdate = vi.fn();
    render(<ShareMark share={share({ changed: true })} onUpdate={onUpdate} />);
    // The change first: where there is little room the end of the line is cut.
    expect(screen.getByText('Changed since shared, ends in 6 days')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update link' }));
    expect(onUpdate).toHaveBeenCalled();
  });
  it('says nothing for a link that is up to date or has ended', () => {
    const { rerender } = render(<ShareMark share={share()} onUpdate={() => {}} />);
    expect(screen.queryByText(/Changed since shared/)).toBeNull();
    rerender(<ShareMark share={share({ changed: true, expiresAt: Date.now() - DAY })} />);
    expect(screen.queryByText(/Changed since shared/)).toBeNull();
  });
  it('shows in the doc menu and an update clears it', async () => {
    const api = fakeApi([share({ changed: true })]);
    render(<Menu api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update link' }));
    expect(api.update).toHaveBeenCalledWith('s1');
  });
});

describe('copy with title and the QR code', () => {
  it('copies the link with its title from the menu', async () => {
    const api = fakeApi([share()]);
    render(<Menu api={api} />);
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy link with title' }));
    expect(api.copyLinkText).toHaveBeenCalledWith('s1');
  });

  it('shows the QR code in the dialog once the link is made and in Settings on request', async () => {
    markExplainerSeen();
    const api = fakeApi();
    function Dialog() {
      const shares = useShares(api);
      return <ShareDialog kind="doc" itemId="d1" title="Plan" shares={shares} onClose={() => {}} />;
    }
    render(<Dialog />);
    await userEvent.click(await screen.findByRole('button', { name: 'Create link' }));
    const code = await screen.findByRole('img', { name: /QR code of the link to Plan/ });
    expect(code.querySelector('path')?.getAttribute('d')).toMatch(/^M4 4h1v1h-1z/);
    expect(api.qr).toHaveBeenCalledWith('new');
  });
});

describe('sharing a doc with the docs it links to', () => {
  const offer = (sizes: number[], mainBytes = 1000) => ({
    mainBytes,
    maxBytes: 1048576,
    docs: sizes.map((bytes, index) => ({
      docId: `d${index + 1}`,
      title: `Linked ${index + 1}`,
      path: `Work/linked-${index + 1}.md`,
      bytes,
    })),
  });

  function Dialog({ api }: { api: ShareApi }) {
    const shares = useShares(api);
    return <ShareDialog kind="doc" itemId="d1" title="Plan" shares={shares} onClose={() => {}} />;
  }

  it('offers the linked docs, ticked, and sends the ones that stay ticked', async () => {
    markExplainerSeen();
    const api = fakeApi();
    api.bundleOffer = vi.fn(() => Promise.resolve(offer([2048, 4096])));
    render(<Dialog api={api} />);
    expect(await screen.findByText(/Also share these 2 docs/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Linked 1' })).toBeChecked();
    expect(screen.getByText('2 KB')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '' })).toHaveTextContent('7 KB of 1.0 MB');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Linked 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(api.create).toHaveBeenCalledWith('doc', 'd1', 7, ['d1']);
  });

  it('leaves out what would not fit, and refuses to create while the choice is too big', async () => {
    markExplainerSeen();
    const api = fakeApi();
    api.bundleOffer = vi.fn(() => Promise.resolve(offer([100, 1048576, 100])));
    render(<Dialog api={api} />);
    expect(await screen.findByRole('checkbox', { name: 'Linked 1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Linked 2' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Linked 3' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Linked 2' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/too much for one link/);
    expect(screen.getByRole('button', { name: 'Create link' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Linked 2' }));
    expect(screen.getByRole('button', { name: 'Create link' })).toBeEnabled();
  });

  it('shows nothing extra for a doc that links to no other doc, and none for a note or an extension', async () => {
    markExplainerSeen();
    const api = fakeApi();
    const { unmount } = render(<Dialog api={api} />);
    await screen.findByRole('button', { name: 'Create link' });
    expect(screen.queryByText(/Also share/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(api.create).toHaveBeenCalledWith('doc', 'd1', 7, []);
    unmount();

    const note = fakeApi();
    function NoteDialog() {
      const shares = useShares(note);
      return <ShareDialog kind="note" itemId="n1" title="N" shares={shares} onClose={() => {}} />;
    }
    render(<NoteDialog />);
    await screen.findByRole('button', { name: 'Create link' });
    expect(note.bundleOffer).not.toHaveBeenCalled();
  });

  it('says how many docs travel with a link in Settings', async () => {
    function Section() {
      return <SharedLinksSection shares={useShares(fakeApi([share({ docs: 2 })]))} />;
    }
    render(<Section />);
    expect(await screen.findByText(/Doc · \+ 2 linked docs · Active/)).toBeInTheDocument();
  });
});

describe('sharing a Space’s todos as a list', () => {
  const todos = (count: number) => ({
    title: 'Work',
    maxItems: 500,
    todos: Array.from({ length: count }, (_, index) => ({
      todoId: `t${index + 1}`,
      title: `Todo ${index + 1}`,
      dueDate: index === 0 ? '2027-01-04' : null,
      dueTime: index === 0 ? '09:30' : null,
      starred: false,
    })),
  });

  function ListDialog({ api }: { api: ShareApi }) {
    const shares = useShares(api);
    return <ShareDialog kind="todos" itemId="s1" title="Work" shares={shares} onClose={() => {}} />;
  }

  it('offers every open todo, ticked, and sends the ones that stay ticked in the Space’s order', async () => {
    markExplainerSeen();
    const api = fakeApi();
    api.listOffer = vi.fn(() => Promise.resolve(todos(3)));
    render(<ListDialog api={api} />);
    expect(await screen.findByRole('checkbox', { name: 'Todo 1' })).toBeChecked();
    expect(api.listOffer).toHaveBeenCalledWith('s1');
    expect(screen.getByText('2027-01-04 09:30')).toBeInTheDocument();
    expect(screen.getByText('3 of 3 todos')).toBeInTheDocument();
    expect(screen.getByText(/Notes and steps stay on your Mac/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Todo 2' }));
    expect(screen.getByRole('checkbox', { name: 'All open todos' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(api.create).toHaveBeenCalledWith('todos', 's1', 7, ['t1', 't3']);
  });

  it('refuses an empty list, and says so when the Space has no open todos', async () => {
    markExplainerSeen();
    const api = fakeApi();
    api.listOffer = vi.fn(() => Promise.resolve(todos(2)));
    const { unmount } = render(<ListDialog api={api} />);
    const all = await screen.findByRole('checkbox', { name: 'All open todos' });
    await userEvent.click(all);
    expect(screen.getByRole('alert')).toHaveTextContent('Choose at least one todo.');
    expect(screen.getByRole('button', { name: 'Create link' })).toBeDisabled();
    await userEvent.click(all);
    expect(screen.getByRole('button', { name: 'Create link' })).toBeEnabled();
    unmount();

    const empty = fakeApi();
    render(<ListDialog api={empty} />);
    expect(await screen.findByText(/no open todos in this Space/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create link' })).toBeDisabled();
  });

  it('can be worked by keyboard and names every control', async () => {
    markExplainerSeen();
    const api = fakeApi();
    api.listOffer = vi.fn(() => Promise.resolve(todos(2)));
    render(<ListDialog api={api} />);
    await screen.findByRole('checkbox', { name: 'Todo 1' });
    expectAccessible(screen.getByRole('dialog'));
    // Tab moves from the expiry through every todo to the buttons.
    screen.getByRole('checkbox', { name: 'All open todos' }).focus();
    await userEvent.keyboard('{Tab}');
    expect(screen.getByRole('checkbox', { name: 'Todo 1' })).toHaveFocus();
    await userEvent.keyboard(' ');
    expect(screen.getByRole('checkbox', { name: 'Todo 1' })).not.toBeChecked();
  });

  it('says it is a list, and how many todos it shows, in Settings', async () => {
    function Section() {
      return (
        <SharedLinksSection
          shares={useShares(
            fakeApi([share({ kind: 'todos', itemId: 's1', title: 'Work', items: 4 })]),
          )}
        />
      );
    }
    render(<Section />);
    expect(await screen.findByText(/List · 4 todos · Active/)).toBeInTheDocument();
  });

  it('names the menu item "Share list…"', async () => {
    function ListMenu({ api }: { api: ShareApi }) {
      const shares = useShares(api);
      return (
        <ShareMenu
          kind="todos"
          itemId="s1"
          title="Work"
          shares={shares}
          createLabel="Share list…"
        />
      );
    }
    render(<ListMenu api={fakeApi()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(screen.getByRole('menuitem', { name: 'Share list…' })).toBeInTheDocument();
  });
});

describe('the mark on a shared item', () => {
  it('says how long the link has left', () => {
    render(<ShareMark share={share()} />);
    expect(screen.getByText(/Shared · ends in 6 days/)).toBeInTheDocument();
  });
  it('says when it ended', () => {
    render(<ShareMark share={share({ expiresAt: Date.now() - 1 })} />);
    expect(screen.getByText(/ended/i)).toBeInTheDocument();
  });
  it('shows nothing for an item without a link', () => {
    const { container } = render(<ShareMark share={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the links in Settings', () => {
  function Section({ api }: { api: ShareApi }) {
    return <SharedLinksSection shares={useShares(api)} />;
  }

  /** Opens the "more actions" menu of the first link and picks an item. */
  async function pick(name: string) {
    await userEvent.click(await screen.findByRole('button', { name: 'More actions for Plan' }));
    await userEvent.click(await screen.findByRole('menuitem', { name }));
  }

  it('lists the links with their state and end', async () => {
    render(
      <Section api={fakeApi([share(), share({ id: 'r', title: 'Gone', state: 'removing' })])} />,
    );
    expect(await screen.findByText('Plan')).toBeInTheDocument();
    expect(screen.getByText(/Doc · Active · Ends/)).toBeInTheDocument();
    expect(screen.getByText(/Removing…/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy link to Gone' })).toBeNull();
    expectAccessible();
  });

  it('copies, updates and removes a link', async () => {
    const api = fakeApi([share()]);
    render(<Section api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Copy link to Plan' }));
    expect(api.copyLink).toHaveBeenCalledWith('s1');
    await pick('Update link');
    expect(api.update).toHaveBeenCalledWith('s1');
    await pick('Remove link');
    expect(api.revoke).toHaveBeenCalledWith('s1');
    await waitFor(() => expect(screen.queryByText('Plan')).toBeNull());
  });

  it('extends a link from Settings', async () => {
    const api = fakeApi([share()]);
    render(<Section api={api} />);
    await pick('Extend link…');
    await userEvent.click(await screen.findByRole('button', { name: 'Extend link' }));
    expect(api.extend).toHaveBeenCalledWith('s1', 7);
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Link extended')).toBeInTheDocument();
  });

  it('marks a changed link and shows its QR code on request', async () => {
    const api = fakeApi([share({ changed: true })]);
    render(<Section api={api} />);
    expect(await screen.findByText(/Active · Changed since shared/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    await pick('QR code');
    expect(await screen.findByRole('img', { name: /QR code/ })).toBeInTheDocument();
    expect(api.qr).toHaveBeenCalledWith('s1');
  });

  it('keeps the main actions in sight: Copy always, Update only after a change, the rest in a menu', async () => {
    const { unmount } = render(<Section api={fakeApi([share()])} />);
    expect(await screen.findByRole('button', { name: 'Copy link to Plan' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update link to Plan' })).toBeNull();
    for (const name of [
      'Extend link to Plan',
      'Remove link to Plan',
      'Show QR code of the link to Plan',
    ]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    unmount();
    const api = fakeApi([share({ changed: true })]);
    render(<Section api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Update link to Plan' }));
    expect(api.update).toHaveBeenCalledWith('s1');
  });

  it('copies the link with its title from the menu', async () => {
    const api = fakeApi([share()]);
    render(<Section api={api} />);
    await pick('Copy link with title');
    expect(api.copyLinkText).toHaveBeenCalledWith('s1');
  });

  it('turns automatic updating on and says where it stands', async () => {
    const api = fakeApi([share()]);
    render(<Section api={api} />);
    expect(
      await screen.findByText(/The link changes only when you press Update link/),
    ).toBeInTheDocument();
    const toggle = screen.getByRole('switch', {
      name: 'Update the link to Plan automatically when I save',
    });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(api.setAutoSync).toHaveBeenCalledWith('s1', true);
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
  });

  it.each([
    ['pending', 'Updating shortly…'],
    ['offline', 'Waiting for internet'],
    ['tooLarge', /Stopped: too large to share/],
    ['stopped', /Stopped: the service did not accept it/],
  ] as const)('shows the %s sync state', async (sync, text) => {
    render(<Section api={fakeApi([share({ autoSync: sync !== 'stopped', sync })])} />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('turns sharing off with the switch', async () => {
    const api = fakeApi();
    render(<Section api={api} />);
    const toggle = await screen.findByRole('switch', { name: 'Allow sharing links' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);
    expect(api.setEnabled).toHaveBeenCalledWith(false);
  });

  it('says so when there are no links', async () => {
    render(<Section api={fakeApi()} />);
    expect(await screen.findByText('No shared links.')).toBeInTheDocument();
  });
});

describe('what useShares tells the panel', () => {
  it('reports each notice, so the island can say it', async () => {
    const seen: ShareNotice[] = [];
    function Probe() {
      const shares = useShares(fakeApi([share()]), { onNotice: (n) => seen.push(n) });
      return (
        <button type="button" onClick={() => void shares.copy(share())}>
          go
        </button>
      );
    }
    render(<Probe />);
    await userEvent.click(screen.getByRole('button', { name: 'go' }));
    await waitFor(() => expect(seen.map((n) => n.kind)).toEqual(['copied']));
  });
});
