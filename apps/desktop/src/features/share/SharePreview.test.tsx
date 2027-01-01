import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { AppError } from '@/lib/ipc/generated/AppError';
import type { Share, ShareApi } from '@/lib/ipc/share';
import { docView, docsOf } from '@viewer/page';
import { parseShared } from '@viewer/render';
import { stringsFor } from '@viewer/strings';
import { markExplainerSeen } from './explainer';
import { scopedViewerCss } from './previewPage';
import { ShareDialog } from './ShareDialog';
import { SharePreview } from './SharePreview';
import { useShares } from './useShares';

const DOC = JSON.stringify({
  v: 2,
  kind: 'doc',
  title: 'Wi-Fi cart',
  markdown:
    '# Wi-Fi cart\n\nSee the [API](?doc=1) and [gone](?doc=7).\n\n![photo](cart.png)\n\n```mermaid\ngraph LR\n```\n\nMore at [the site](https://example.com).\n',
  sharedAt: 1797500000000,
  docs: [{ id: '1', title: 'API', markdown: '# API\n\nBack to the [cart](?doc=0).\n' }],
});

const LIST = JSON.stringify({
  v: 3,
  kind: 'todos',
  title: 'Office',
  sharedAt: 1797500000000,
  items: [
    { key: 'a1b2c3d4e5f60718', title: 'Send the report', done: false, starred: true },
    { key: '0f1e2d3c4b5a6978', title: 'Beli kopi', done: true, starred: false },
  ],
});

const page = () => screen.getByTestId('share-preview-page').shadowRoot as ShadowRoot;

beforeEach(() => {
  void i18n.changeLanguage('en');
  localStorage.clear();
});

describe('the preview of a link', () => {
  it('draws the payload with the shared page’s own code, so it matches what a reader sees', async () => {
    render(<SharePreview text={DOC} error={null} onClose={() => {}} />);
    await waitFor(() => expect(page().querySelector('h1.title')).not.toBeNull());

    const payload = parseShared(DOC);
    if (!payload || payload.kind === 'todos') throw new Error('not a doc');
    const { head, article } = docView(docsOf(payload), 0, {
      sharedAt: payload.sharedAt,
      t: stringsFor('en'),
      language: 'en',
      here: { pathname: '', hash: '' },
      go: () => {},
    });
    expect(page().querySelector('header')?.textContent).toBe(head.textContent);
    expect(page().querySelector('article')?.innerHTML).toBe(article.innerHTML);
  });

  it('says what the reader will not get: pictures, diagrams and links to docs left out', async () => {
    render(<SharePreview text={DOC} error={null} onClose={() => {}} />);
    const marks = await screen.findByRole('list', { name: 'What the reader will not get' });
    expect(marks).toHaveTextContent('1 picture will not show');
    expect(marks).toHaveTextContent('1 diagram shows as its source text');
    expect(marks).toHaveTextContent('1 link goes to a file that is not shared');
  });

  it('moves between the docs of a bundle, and no link takes the window anywhere', async () => {
    render(<SharePreview text={DOC} error={null} onClose={() => {}} />);
    await waitFor(() => expect(page().querySelector('h1.title')).toHaveTextContent('Wi-Fi cart'));

    const outside = page().querySelector<HTMLAnchorElement>('a[href="https://example.com"]');
    expect(outside).not.toBeNull();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
    outside?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);

    const api = [...page().querySelectorAll<HTMLAnchorElement>('article a')].find(
      (link) => link.textContent === 'API',
    );
    api?.click();
    await waitFor(() => expect(page().querySelector('h1.title')).toHaveTextContent('API'));
  });

  it('shows a list as the reader’s checklist, without keeping ticks', async () => {
    render(<SharePreview text={LIST} error={null} onClose={() => {}} />);
    await waitFor(() => expect(page().querySelector('h1.title')).toHaveTextContent('Office'));
    expect(page().textContent).toContain('Send the report');
    expect(page().textContent).toContain('Beli kopi');
    expect(Object.keys(localStorage)).toHaveLength(0);
  });

  it('shows findings with the picture a link would get, and says when one cannot be read', async () => {
    const item = (key: string, over: object) => ({
      ...{ key, kind: 'issue', title: 'Total is wrong', foundAt: 1797500000000 },
      ...{ state: 'open', round: 1, ...over },
    });
    const text = JSON.stringify({
      ...{ v: 4, kind: 'findings', title: 'Shop', sharedAt: 1797500000000, answers: true },
      items: [
        item('a1b2c3d4e5f60718', { picture: { file: 'f1', width: 40, height: 20 } }),
        item('0f1e2d3c4b5a6978', { picture: { file: 'f2', width: 40, height: 20 } }),
        item('1f1e2d3c4b5a6978', {
          picture: { file: 'f1', width: 40, height: 20 },
          more: [{ file: 'f3', width: 40, height: 20 }],
        }),
      ],
    });
    const picture = vi.fn((id: string) =>
      id === 'f1' ? Promise.resolve('data:image/jpeg;base64,AA') : Promise.reject(new Error('no')),
    );
    render(<SharePreview text={text} error={null} onClose={() => {}} picture={picture} />);
    await waitFor(() => expect(page().querySelector('h1.title')).toHaveTextContent('Shop'));
    await waitFor(() =>
      expect(page().querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,AA'),
    );
    expect(page().querySelectorAll('li.finding')).toHaveLength(3);
    // Several can be looked through, as a developer will.
    page().querySelector<HTMLElement>('[aria-label="Next picture"]')?.click();
    expect(page().querySelector('.turn')).toHaveTextContent('2 of 2');
    expect(page().textContent).toContain('The picture could not be opened.');
  });

  it('says when the item is too large to share', () => {
    const error: AppError = { code: 'invalid', field: 'body', reason: 'too_long' };
    render(<SharePreview text={null} error={error} onClose={() => {}} />);
    expect(screen.getByRole('list', { name: 'What the reader will not get' })).toHaveTextContent(
      /too large/i,
    );
  });

  it('scopes the page’s stylesheet to the preview', () => {
    const css = scopedViewerCss(
      ':root { --a: 1 }\n:root[data-theme="dark"] { --a: 2 }\nbody { margin: 0 }\n#app { max-width: 1px }\narticle tbody td { x: y }',
    );
    expect(css).not.toMatch(/:root|#app|(^|\s)body\s*\{/m);
    expect(css).toContain('.page[data-theme="dark"]');
    expect(css).toContain('.page-inner');
    expect(css).toContain('article tbody td');
  });
});

describe('the Preview button of the Share dialog', () => {
  const share = (over: Partial<Share> = {}): Share => ({
    id: 'new',
    kind: 'doc',
    itemId: 'd1',
    title: 'Plan',
    expiresAt: Date.now() + 7 * 86_400_000,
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

  function api(): ShareApi {
    return {
      list: vi.fn(() => Promise.resolve([])),
      create: vi.fn(() => Promise.resolve(share())),
      bundleOffer: vi.fn(() => Promise.resolve({ mainBytes: 1000, maxBytes: 1048576, docs: [] })),
      listOffer: vi.fn(() => Promise.resolve({ title: 'Work', maxItems: 500, todos: [] })),
      preview: vi.fn(() => Promise.resolve(DOC)),
      update: vi.fn(() => Promise.resolve(share())),
      extend: vi.fn(() => Promise.resolve(share())),
      setAutoSync: vi.fn(() => Promise.resolve(share())),
      findingsOffer: vi.fn(() =>
        Promise.resolve({ findings: 0, pictures: 0, recordings: 0, places: false, problem: null }),
      ),
      createFindings: vi.fn(() => Promise.resolve(share())),
      setAnswers: vi.fn(() => Promise.resolve(share())),
      setWriting: vi.fn(() => Promise.resolve(share())),
      revoke: vi.fn(() => Promise.resolve()),
      copyLink: vi.fn(() => Promise.resolve(true)),
      copyLinkText: vi.fn(() => Promise.resolve(true)),
      qr: vi.fn(() => Promise.resolve({ size: 1, modules: [true] })),
      enabled: vi.fn(() => Promise.resolve(true)),
      setEnabled: vi.fn(() => Promise.resolve()),
      onChanged: vi.fn(() => Promise.resolve(() => {})),
    };
  }

  function Dialog({ fake, onClose }: { fake: ShareApi; onClose: () => void }) {
    const shares = useShares(fake);
    return <ShareDialog kind="doc" itemId="d1" title="Plan" shares={shares} onClose={onClose} />;
  }

  it('opens the preview without making a link, and Escape goes back to the dialog', async () => {
    markExplainerSeen();
    const fake = api();
    const onClose = vi.fn();
    render(<Dialog fake={fake} onClose={onClose} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Preview' }));

    const preview = await screen.findByRole('dialog', { name: 'Preview' });
    expect(fake.preview).toHaveBeenCalledWith('doc', 'd1', []);
    expect(fake.create).not.toHaveBeenCalled();
    expect(within(preview).getByRole('button', { name: 'Back' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Preview' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Preview' })).toHaveFocus();
  });
});
