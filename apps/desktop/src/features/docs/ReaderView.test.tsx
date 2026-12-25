import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Doc } from '@/lib/ipc/data';
import type { DocExport } from './export/useDocExport';
import { ReaderView } from './ReaderView';
import type { TaskToggle } from './useTaskToggle';

const doc: Doc = {
  id: 'd1',
  spaceId: 's',
  title: 'Plan',
  path: 'Work/plan.md',
  contentHash: 'h',
  createdAt: 0,
  updatedAt: 0,
};

function setup(text: string | null, overrides: Partial<DocExport> = {}, error = null) {
  const exporter: DocExport = {
    note: null,
    saveMarkdown: vi.fn(() => Promise.resolve()),
    copyMarkdown: vi.fn(() => Promise.resolve()),
    copyRichText: vi.fn(() => Promise.resolve()),
    openReader: vi.fn(() => Promise.resolve()),
    print: vi.fn(() => Promise.resolve()),
    exportPdf: vi.fn(() => Promise.resolve()),
    openLink: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
  const view = render(<ReaderView doc={doc} text={text} error={error} exporter={exporter} />);
  return { exporter, ...view };
}

describe('ReaderView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('finds in the page with ⌘F, and goes on with ⌘G', async () => {
    // jsdom has no layout, so a range has no box there and nothing scrolls.
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    Element.prototype.scrollBy ??= () => {};
    setup('# Plan\n\nA **plan** and one more plan.');
    await userEvent.keyboard('{Meta>}f{/Meta}');
    const field = screen.getByRole('textbox', { name: 'Find in this doc' });
    expect(field).toHaveFocus();
    await userEvent.type(field, 'plan');
    expect(screen.getByRole('search')).toHaveTextContent('1 of 3');
    await userEvent.keyboard('{Meta>}g{/Meta}');
    expect(screen.getByRole('search')).toHaveTextContent('2 of 3');
    await userEvent.keyboard('{Meta>}{Shift>}g{/Shift}{/Meta}{Shift>}{Enter}{/Shift}');
    expect(screen.getByRole('search')).toHaveTextContent('3 of 3');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('shows the document rendered, never as markup from the file', () => {
    const { container } = setup(
      '# Weekly plan\n\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1))',
    );
    expect(screen.getByRole('heading', { name: 'Weekly plan' })).toBeInTheDocument();
    expect(container.querySelector('table')).not.toBeNull();
    expect(container.querySelector('input[type=checkbox]')).toBeChecked();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
    expect(container).toHaveTextContent('<script>alert(1)</script>');
  });

  it('marks the toolbar so the print stylesheet can leave it out', () => {
    const { container } = setup('text');
    expect(container.querySelector('header')?.className).toContain('no-print');
    expect(container.querySelector('article')?.className).toContain('reading');
  });

  it('saves a PDF, prints, and copies as rich text, from the toolbar', async () => {
    const { exporter } = setup('text');
    await userEvent.click(screen.getByRole('button', { name: 'Export as PDF…' }));
    expect(exporter.exportPdf).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Print…' }));
    expect(exporter.print).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Copy as rich text' }));
    expect(exporter.copyRichText).toHaveBeenCalledOnce();
  });

  it('says it is opening, says an empty doc is empty, and cannot print before there is text', () => {
    setup(null);
    expect(screen.getByText('Opening…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export as PDF…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Print…' })).toBeDisabled();
    document.body.innerHTML = '';
    setup('  \n');
    expect(screen.getByText('This doc is empty.')).toBeInTheDocument();
  });

  it('shows why a doc could not be read', () => {
    setup(null, {}, { code: 'not_found', entity: 'doc' } as never);
    expect(screen.getByRole('alert')).toHaveTextContent('no longer exists');
  });

  it('shows what an action did', () => {
    setup('text', { note: { kind: 'ok', key: 'copiedRichText' } });
    expect(screen.getByText('Copied as rich text')).toBeInTheDocument();
  });
});

describe('ticking tasks in the reading view', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  const tasks = (over: Partial<TaskToggle> = {}): TaskToggle => ({
    toggle: vi.fn(() => Promise.resolve()),
    undo: vi.fn(() => Promise.resolve()),
    canUndo: false,
    error: null,
    ...over,
  });

  function show(text: string, toggle: TaskToggle) {
    const exporter = {
      note: null,
      saveMarkdown: vi.fn(),
      copyMarkdown: vi.fn(),
      copyRichText: vi.fn(),
      openReader: vi.fn(),
      print: vi.fn(),
      exportPdf: vi.fn(),
      openLink: vi.fn(),
    } as unknown as DocExport;
    return render(
      <ReaderView doc={doc} text={text} error={null} exporter={exporter} tasks={toggle} />,
    );
  }

  it('names each box by its task and sends its place when clicked or pressed', async () => {
    const toggle = tasks();
    show('- [ ] write\n- [x] ship\n', toggle);
    const ship = screen.getByRole('checkbox', { name: 'ship' });
    expect(ship).toBeEnabled();
    expect(ship).toBeChecked();
    await userEvent.click(ship);
    expect(toggle.toggle).toHaveBeenCalledWith(1);
    // The box shows the text, not the click: it changes when the saved text comes back.
    expect(ship).toBeChecked();
    screen.getByRole('checkbox', { name: 'write' }).focus();
    await userEvent.keyboard(' ');
    expect(toggle.toggle).toHaveBeenLastCalledWith(0);
  });

  it('keeps a box inside a quote read-only', () => {
    show('> - [ ] quoted\n\n- [ ] mine\n', tasks());
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes[0]).toBeDisabled();
    expect(boxes[1]).toBeEnabled();
  });

  it('offers Undo after a tick, by button and by ⌘Z', async () => {
    const toggle = tasks({ canUndo: true });
    show('- [x] a\n', toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Undo tick' }));
    await userEvent.keyboard('{Meta>}z{/Meta}');
    expect(toggle.undo).toHaveBeenCalledTimes(2);
  });

  it('says why a tick was not saved', () => {
    show('- [ ] a\n', tasks({ error: { code: 'conflict', entity: 'doc' } }));
    expect(screen.getByRole('alert')).toHaveTextContent(/changed in another app/);
  });

  it('leaves every box read-only without a way to save', () => {
    setup('- [ ] a\n');
    expect(screen.getByRole('checkbox')).toBeDisabled();
  });
});
