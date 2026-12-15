import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Doc } from '@/lib/ipc/data';
import type { DocExport } from './export/useDocExport';
import { ReaderView } from './ReaderView';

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
