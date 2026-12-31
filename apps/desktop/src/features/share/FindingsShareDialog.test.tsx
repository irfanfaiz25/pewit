import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectAccessible } from '@/test/a11y';
import i18n from '@/lib/i18n';
import type { FindingsOffer, Share, ShareApi, ShareProgress } from '@/lib/ipc/share';
import { SharedLinksSection } from '../settings/SharedLinksSection';
import { markExplainerSeen } from './explainer';
import { ShareMenu } from './ShareMenu';
import { useShares } from './useShares';

const link = (over: Partial<Share> = {}): Share => ({
  ...{ id: 's1', kind: 'project', itemId: 'p1', title: 'Shop', state: 'active' },
  ...{ expiresAt: Date.now() + 30 * 86_400_000, createdAt: 1, updatedAt: 1, changed: false },
  ...{
    docs: 0,
    items: 3,
    autoSync: false,
    sync: 'off',
    answers: true,
    writing: false,
    untilDone: true,
  },
  ...{ waiting: false, uncovered: false },
  ...over,
});

function fakeApi(links: Share[] = [], offer: Partial<FindingsOffer> = {}) {
  return {
    list: vi.fn(() => Promise.resolve(links)),
    enabled: vi.fn(() => Promise.resolve(true)),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
    findingsOffer: vi.fn(() =>
      Promise.resolve({
        findings: 3,
        pictures: 2,
        recordings: 0,
        places: true,
        problem: null,
        ...offer,
      }),
    ),
    createFindings: vi.fn<ShareApi['createFindings']>((_kind, _item, chosen) =>
      Promise.resolve(link({ answers: chosen.answers, untilDone: chosen.days === null })),
    ),
    setAnswers: vi.fn((_id: string, answers: boolean) => Promise.resolve(link({ answers }))),
    setWriting: vi.fn((_id: string, writing: boolean) => Promise.resolve(link({ writing }))),
    copyLink: vi.fn(() => Promise.resolve(true)),
    qr: vi.fn(() => Promise.resolve({ size: 1, modules: [true] })),
  };
}
type Fake = ReturnType<typeof fakeApi>;

function Menu({ api }: { api: Fake }) {
  const shares = useShares(api as unknown as ShareApi);
  return <ShareMenu kind="project" itemId="p1" title="Shop" shares={shares} />;
}

async function openDialog(api: Fake) {
  render(<Menu api={api} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Create link…' }));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(api.findingsOffer).toHaveBeenCalledWith('project', 'p1'));
  return within(dialog);
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  localStorage.clear();
  markExplainerSeen();
});

describe('sharing findings', () => {
  it('works until everything is done, with answers, unless chosen otherwise', async () => {
    const api = fakeApi();
    const dialog = await openDialog(api);
    expect(await dialog.findByText('3 findings, 2 pictures')).toBeInTheDocument();
    expect(dialog.getByText(/where it was seen/)).toBeInTheDocument();
    expectAccessible(screen.getByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Create link' }));
    expect(api.createFindings.mock.lastCall?.slice(0, 3)).toEqual([
      'project',
      'p1',
      { days: null, answers: true, writing: true },
    ]);
    expect(await dialog.findByText('Works until everything is done.')).toBeInTheDocument();
    expect(api.copyLink).toHaveBeenCalledWith('s1');
  });

  it('says that a recording is sent whole', async () => {
    const dialog = await openDialog(fakeApi([], { recordings: 1 }));
    expect(await dialog.findByText('3 findings, 2 pictures, 1 recording')).toBeInTheDocument();
    expect(dialog.getByText(/^A recording is sent whole/)).toBeInTheDocument();
  });

  it('takes a number of days and leaves answers off', async () => {
    const api = fakeApi();
    const dialog = await openDialog(api);
    await userEvent.click(dialog.getByRole('button', { name: '7 days' }));
    await userEvent.click(dialog.getByRole('switch', { name: 'Developers can mark as fixed' }));
    // Nobody can write where nobody can answer.
    expect(dialog.getByRole('switch', { name: 'Developers can ask and write' })).toBeDisabled();
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Create link' })).toBeEnabled());
    await userEvent.click(dialog.getByRole('button', { name: 'Create link' }));
    expect(api.createFindings.mock.lastCall?.[2]).toEqual({
      days: 7,
      answers: false,
      writing: false,
    });
  });

  it.each([
    ['empty', /nothing to share/],
    ['too_many', /up to 500 findings/],
    ['too_many_pictures', /up to 200 pictures/],
    ['too_large', /too much text/],
  ] as const)('says why it cannot be made (%s), before anything is sent', async (problem, text) => {
    const api = fakeApi([], { problem });
    const dialog = await openDialog(api);
    expect(await dialog.findByRole('alert')).toHaveTextContent(text);
    expect(dialog.getByRole('button', { name: 'Create link' })).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'Preview' })).toBeDisabled();
  });

  it('says how far the pictures are, and keeps what was chosen when it fails', async () => {
    const api = fakeApi();
    let report: (progress: ShareProgress) => void = () => {};
    let fail: (reason: unknown) => void = () => {};
    api.createFindings.mockImplementation((_kind, _item, _link, onProgress) => {
      report = onProgress;
      return new Promise((_, reject) => {
        fail = reject;
      });
    });
    const dialog = await openDialog(api);
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Create link' })).toBeEnabled());
    await userEvent.click(dialog.getByRole('button', { name: 'Create link' }));
    report({ done: 1, total: 2 });
    expect(await dialog.findByText('Sending pictures: 1 of 2')).toBeInTheDocument();
    fail({ code: 'offline' });
    expect(await dialog.findByRole('alert')).toBeInTheDocument();
    expect(dialog.queryByText(/Sending pictures/)).toBeNull();
    expect(dialog.getByRole('button', { name: /internet/i })).toBeEnabled();
  });

  it('turns answers off on a link, and has no Extend while it lasts until done', async () => {
    const api = fakeApi([link()]);
    render(<Menu api={api} />);
    await screen.findByText('Shared · works until everything is done');
    await userEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(screen.queryByRole('menuitem', { name: 'Extend link…' })).toBeNull();
    await userEvent.click(
      screen.getByRole('menuitemcheckbox', { name: 'Developers can mark as fixed' }),
    );
    expect(api.setAnswers).toHaveBeenCalledWith('s1', false);
  });

  it('lets developers write on a link from before, when that is turned on', async () => {
    const api = fakeApi([link()]);
    render(<Menu api={api} />);
    await screen.findByText('Shared · works until everything is done');
    await userEvent.click(screen.getByRole('button', { name: 'Share' }));
    const item = screen.getByRole('menuitemcheckbox', { name: 'Developers can ask and write' });
    expect(item).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(item);
    expect(api.setWriting).toHaveBeenCalledWith('s1', true);
  });

  it('says that the newest states wait', async () => {
    render(<Menu api={fakeApi([link({ waiting: true })])} />);
    expect(await screen.findByText('Newest states wait for internet')).toBeInTheDocument();
  });

  it('is in the list of links in Settings', async () => {
    const api = fakeApi([link({ waiting: true })]);
    const Section = () => <SharedLinksSection shares={useShares(api as unknown as ShareApi)} />;
    render(<Section />);
    expect(await screen.findByText(/3 findings/)).toHaveTextContent(/until everything is done/);
    expect(screen.getByText(/3 findings/)).toHaveTextContent(/Newest states wait for internet/);
  });
});
