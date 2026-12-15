import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Doc } from '@/lib/ipc/data';
import { DocsSection } from './DocsSection';
import type { DocsState } from './useDocs';

const doc = (id: string, title: string): Doc => ({
  id,
  spaceId: 'a',
  title,
  path: `Work/${id}.md`,
  contentHash: 'h',
  createdAt: 0,
  updatedAt: 0,
});

function setup(overrides: Partial<DocsState> = {}) {
  const state: DocsState = {
    docs: [],
    loading: false,
    error: null,
    lastDeleted: null,
    create: vi.fn(() => Promise.resolve(true)),
    open: vi.fn(),
    remove: vi.fn(),
    undoDelete: vi.fn(),
    dismissError: vi.fn(),
    ...overrides,
  };
  render(<DocsSection state={state} />);
  return state;
}

describe('DocsSection', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says so when there are no docs', () => {
    setup();
    expect(screen.getByText(/No docs yet/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Docs' })).toBeInTheDocument();
  });

  it('lists each doc with its file path and when it was edited', () => {
    setup({ docs: [doc('plan', 'Plan'), doc('budget', 'Budget')] });
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText(/File: Work\/budget\.md · Edited /)).toBeInTheDocument();
    expect(screen.getByText('2 docs')).toBeInTheDocument();
  });

  it('creates a doc with Enter and clears the line only when it was created', async () => {
    const state = setup();
    const input = screen.getByRole('textbox', { name: 'New doc' });
    await userEvent.type(input, 'Roadmap{Enter}');
    expect(state.create).toHaveBeenCalledWith('Roadmap');
    expect(input).toHaveValue('');
  });

  it('keeps the typed title when creating fails', async () => {
    setup({ create: vi.fn(() => Promise.resolve(false)) });
    const input = screen.getByRole('textbox', { name: 'New doc' });
    await userEvent.type(input, 'Roadmap{Enter}');
    expect(input).toHaveValue('Roadmap');
  });

  it('ignores an empty title', async () => {
    const state = setup();
    await userEvent.type(screen.getByRole('textbox', { name: 'New doc' }), '   {Enter}');
    expect(state.create).not.toHaveBeenCalled();
  });

  it('opens a doc in the editor from its title', async () => {
    const state = setup({ docs: [doc('plan', 'Plan')] });
    await userEvent.click(screen.getByRole('button', { name: 'Open Plan' }));
    expect(state.open).toHaveBeenCalledWith(expect.objectContaining({ id: 'plan' }));
  });

  it('deletes a doc and offers undo', async () => {
    const state = setup({
      docs: [doc('plan', 'Plan')],
      lastDeleted: doc('old', 'Old plan'),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Plan' }));
    expect(state.remove).toHaveBeenCalledOnce();
    expect(screen.getByText('Deleted “Old plan”')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(state.undoDelete).toHaveBeenCalledOnce();
  });

  it('shows a translated message for a conflict or a missing doc', () => {
    setup({ error: { code: 'conflict', entity: 'doc' } });
    expect(screen.getByRole('alert')).toHaveTextContent('changed in another app');
  });
});
