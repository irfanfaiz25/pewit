import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { ExportMenu } from './ExportMenu';
import type { DocExport } from './useDocExport';

function setup() {
  const exporter: DocExport = {
    note: null,
    saveMarkdown: vi.fn(() => Promise.resolve()),
    copyMarkdown: vi.fn(() => Promise.resolve()),
    copyRichText: vi.fn(() => Promise.resolve()),
    openReader: vi.fn(() => Promise.resolve()),
    print: vi.fn(() => Promise.resolve()),
    exportPdf: vi.fn(() => Promise.resolve()),
    openLink: vi.fn(() => Promise.resolve()),
  };
  render(<ExportMenu exporter={exporter} />);
  return exporter;
}

describe('ExportMenu', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is closed until opened, and announces that it is a menu', async () => {
    setup();
    const trigger = screen.getByRole('button', { name: 'Export' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).toBeNull();
    await userEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Export' })).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Save a copy as Markdown…',
      'Copy as Markdown',
      'Copy as rich text',
      'Reading view and PDF…',
    ]);
  });

  it('puts the focus on the first choice when it opens', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(screen.getByRole('menuitem', { name: 'Save a copy as Markdown…' })).toHaveFocus();
  });

  it('runs the choice, closes, and gives the focus back to the button', async () => {
    const exporter = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Copy as rich text' }));
    expect(exporter.copyRichText).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
  });

  it('works with the keyboard: arrows move around the ends, Enter picks, Esc closes', async () => {
    const exporter = setup();
    screen.getByRole('button', { name: 'Export' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Save a copy as Markdown…' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Reading view and PDF…' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Copy as Markdown' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(exporter.copyMarkdown).toHaveBeenCalledOnce();

    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
  });

  it('closes on a click elsewhere', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await userEvent.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
