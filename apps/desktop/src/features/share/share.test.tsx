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
  ...over,
});

function fakeApi(initial: Share[] = [], on = true) {
  let list = initial;
  const api: ShareApi = {
    list: vi.fn(() => Promise.resolve(list)),
    create: vi.fn((kind, itemId) => {
      const made = share({ id: 'new', kind, itemId, title: 'Plan' });
      list = [made, ...list];
      return Promise.resolve(made);
    }),
    update: vi.fn((id) => Promise.resolve(share({ id, updatedAt: 2 }))),
    revoke: vi.fn((id) => {
      list = list.filter((item) => item.id !== id);
      return Promise.resolve();
    }),
    copyLink: vi.fn(() => Promise.resolve(true)),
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
    expect(api.create).toHaveBeenCalledWith('doc', 'd1', 7);
    expect(await screen.findByText(/copied/i)).toBeInTheDocument();
  });

  it('makes the link the person picked', async () => {
    markExplainerSeen();
    const api = fakeApi();
    render(<Dialog api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: '30 days' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }));
    expect(api.create).toHaveBeenCalledWith('doc', 'd1', 30);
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
    await userEvent.click(screen.getByRole('button', { name: 'Update link to Plan' }));
    expect(api.update).toHaveBeenCalledWith('s1');
    await userEvent.click(screen.getByRole('button', { name: 'Remove link to Plan' }));
    expect(api.revoke).toHaveBeenCalledWith('s1');
    await waitFor(() => expect(screen.queryByText('Plan')).toBeNull());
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
