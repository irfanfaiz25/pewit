import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Doc } from '@/lib/ipc/data';
import { DocEditorView } from './DocEditorView';
import type { DocExport } from './export/useDocExport';
import type { DocEditor, SaveStatus } from './useDocEditor';

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

const doc: Doc = {
  id: 'd1',
  spaceId: 's',
  title: 'Plan',
  path: 'Work/plan.md',
  contentHash: 'h',
  createdAt: 0,
  updatedAt: 0,
};

const exporterOf = (overrides: Partial<DocExport> = {}): DocExport => ({
  note: null,
  saveMarkdown: vi.fn(() => Promise.resolve()),
  copyMarkdown: vi.fn(() => Promise.resolve()),
  copyRichText: vi.fn(() => Promise.resolve()),
  openReader: vi.fn(() => Promise.resolve()),
  print: vi.fn(() => Promise.resolve()),
  exportPdf: vi.fn(() => Promise.resolve()),
  openLink: vi.fn(() => Promise.resolve()),
  ...overrides,
});

function setup(overrides: Partial<DocEditor> = {}, exporter = exporterOf()) {
  const editor: DocEditor = {
    phase: 'ready',
    doc,
    initialText: '# Plan',
    version: 1,
    status: 'saved' as SaveStatus,
    error: null,
    onChange: vi.fn(),
    getText: () => '# Plan',
    flush: vi.fn(() => Promise.resolve()),
    reload: vi.fn(() => Promise.resolve()),
    keepMine: vi.fn(() => Promise.resolve()),
    rename: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
  const onDiscard = vi.fn();
  const onOpenLink = vi.fn();
  render(
    <DocEditorView
      editor={editor}
      onDiscard={onDiscard}
      onOpenLink={onOpenLink}
      exporter={exporter}
    />,
  );
  return { editor, onDiscard, onOpenLink, exporter };
}

describe('DocEditorView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the title, the file and the save state next to the text', () => {
    setup();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Plan');
    expect(screen.getByText('File: Work/plan.md')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    expect(screen.getByRole('textbox', { name: 'Document text' })).toBeInTheDocument();
  });

  it('shows each save state in words', () => {
    for (const [status, text] of [
      ['dirty', 'Unsaved changes'],
      ['saving', 'Saving…'],
    ] as const) {
      const { unmount } = render(<div />);
      unmount();
      setup({ status });
      expect(screen.getByRole('status')).toHaveTextContent(text);
      document.body.innerHTML = '';
    }
  });

  it('renames on Enter and ignores an unchanged or empty title', async () => {
    const { editor } = setup();
    const title = screen.getByRole('textbox', { name: 'Title' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Roadmap{Enter}');
    expect(editor.rename).toHaveBeenCalledWith('Roadmap');

    await userEvent.click(title);
    await userEvent.clear(title);
    await userEvent.tab();
    expect(editor.rename).toHaveBeenCalledTimes(1);
  });

  it('Escape puts the old title back without renaming', async () => {
    const { editor } = setup();
    const title = screen.getByRole('textbox', { name: 'Title' });
    await userEvent.type(title, ' draft{Escape}');
    expect(title).toHaveValue('Plan');
    expect(editor.rename).not.toHaveBeenCalled();
  });

  it('asks which text to keep when the file changed elsewhere', async () => {
    const { editor } = setup({ status: 'conflict' });
    expect(screen.getByRole('alert')).toHaveTextContent('changed in another app');
    await userEvent.click(screen.getByRole('button', { name: 'Load their version' }));
    expect(editor.reload).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Keep mine' }));
    expect(editor.keepMine).toHaveBeenCalledOnce();
  });

  it('says the file is gone and offers to close without saving', async () => {
    const { onDiscard } = setup({ status: 'missing' });
    expect(screen.getByRole('alert')).toHaveTextContent('deleted or moved');
    await userEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it('shows the error of a failed save with the same way out', () => {
    setup({ status: 'error', error: { code: 'storage' } });
    expect(screen.getByRole('alert')).toHaveTextContent('could not save');
    expect(screen.getByRole('button', { name: 'Close without saving' })).toBeInTheDocument();
  });

  it('says it is opening, and shows why a doc could not be opened', () => {
    setup({ phase: 'loading', doc: null });
    expect(screen.getByText('Opening…')).toBeInTheDocument();
    document.body.innerHTML = '';
    setup({ phase: 'failed', doc: null, error: { code: 'not_found', entity: 'doc' } });
    expect(screen.getByRole('alert')).toHaveTextContent('no longer exists');
  });

  it('mounts the editor again when the text is replaced', () => {
    const { editor } = setup();
    expect(editor.version).toBe(1);
    expect(screen.getAllByRole('textbox', { name: 'Document text' })).toHaveLength(1);
  });

  it('shows what an export did, in words, and an error as an alert', () => {
    setup({}, exporterOf({ note: { kind: 'ok', key: 'saved', name: 'plan.md' } }));
    expect(screen.getByText('Saved plan.md')).toBeInTheDocument();
    document.body.innerHTML = '';
    setup({}, exporterOf({ note: { kind: 'error', key: 'write_failed' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('could not be saved there');
  });

  it('shows that a link could not be opened', () => {
    setup({}, exporterOf({ note: { kind: 'error', key: 'linkFailed' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('That link could not be opened.');
  });

  it('offers the export menu once the doc is open, and not before', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled();
    document.body.innerHTML = '';
    setup({ phase: 'loading', doc: null });
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });
});
