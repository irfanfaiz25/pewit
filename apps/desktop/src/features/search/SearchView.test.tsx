import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { DataApi, SearchHit, Space } from '@/lib/ipc/data';
import { SearchView } from './SearchView';

const work: Space = {
  id: 's1',
  name: 'Work',
  color: 'sage',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
};
const hit: SearchHit = {
  kind: 'note',
  id: 'n1',
  spaceId: 's1',
  title: 'Groceries',
  snippet: 'milk and eggs',
  private: false,
};

function setup(hits: SearchHit[] = [hit]) {
  const api = { search: vi.fn(() => Promise.resolve(hits)) } as unknown as DataApi;
  const onOpen = vi.fn();
  const onClose = vi.fn();
  render(<SearchView api={api} spaces={[work]} onOpen={onOpen} onClose={onClose} />);
  return { api, onOpen, onClose, user: userEvent.setup() };
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });

describe('SearchView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('has the cursor in the box and searches as you type', async () => {
    const { api, user } = setup();
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveFocus();
    await user.keyboard('milk');
    await settle();
    expect(api.search).toHaveBeenLastCalledWith('milk');
    expect(screen.getByText('1 result')).toBeInTheDocument();
    expect(screen.getByText('Work')).toBeInTheDocument();
  });

  it('does not search for a blank query', async () => {
    const { api, user } = setup();
    await user.keyboard('   ');
    await settle();
    expect(api.search).not.toHaveBeenCalled();
  });

  it('says that a note is private and nothing of its text', async () => {
    const { user } = setup([{ ...hit, title: '', snippet: '', private: true }]);
    await user.keyboard('milk');
    await settle();
    expect(screen.getByRole('button', { name: /Untitled note/ })).toHaveTextContent('Private');
  });

  it('opens a result', async () => {
    const { onOpen, user } = setup();
    await user.keyboard('milk');
    await settle();
    await user.click(screen.getByRole('button', { name: /Groceries/ }));
    expect(onOpen).toHaveBeenCalledWith(hit);
  });

  it('says what each result is (todo, note or doc) and what can be searched', async () => {
    const hits: SearchHit[] = [
      { ...hit, kind: 'todo', id: 't1', title: 'Pay bill' },
      { ...hit, kind: 'note', id: 'n1', title: 'Groceries' },
      { ...hit, kind: 'doc', id: 'd1', title: 'Roadmap' },
    ];
    const { user } = setup(hits);
    expect(screen.getByPlaceholderText('Search todos, notes and docs')).toBeInTheDocument();
    await user.keyboard('a');
    await settle();
    for (const [kind, title] of [
      ['Todo', 'Pay bill'],
      ['Note', 'Groceries'],
      ['Doc', 'Roadmap'],
    ] as const) {
      const row = screen.getByRole('button', { name: new RegExp(title) });
      expect(row).toHaveTextContent(kind);
    }
  });

  it('says so when nothing is found', async () => {
    const { user } = setup([]);
    await user.keyboard('zzz');
    await settle();
    expect(screen.getByText('Nothing found.')).toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    const { onClose, user } = setup();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('takes Escape from the panel even when the field lost the focus', async () => {
    const hidePanel = vi.fn();
    const onWindow = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) hidePanel();
    };
    window.addEventListener('keydown', onWindow);
    const { onClose, user } = setup();
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(hidePanel).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onWindow);
  });
});
