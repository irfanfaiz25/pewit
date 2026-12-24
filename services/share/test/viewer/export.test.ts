import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildExport } from '../../viewer/export';
import { stringsFor } from '../../viewer/strings';

const download = vi.hoisted(() => vi.fn());
const print = vi.hoisted(() => vi.fn());
vi.mock('../../viewer/download', () => ({ downloadMarkdown: download }));
vi.mock('../../viewer/print', () => ({ printPage: print }));

function menu(language = 'en') {
  const box = buildExport({ strings: stringsFor(language), markdown: '# Doc\n', title: 'Doc' });
  const other = document.createElement('button');
  document.body.replaceChildren(box, other);
  const get = (selector: string) => box.querySelector(selector) as HTMLElement;
  return { box, other, button: get('.export-button'), panel: get('.export-panel'), get };
}
const isOpen = ({ button, panel }: ReturnType<typeof menu>) => {
  expect(button.getAttribute('aria-expanded')).toBe(String(!panel.hidden));
  return !panel.hidden;
};

beforeEach(() => {
  download.mockClear();
  print.mockClear();
});

describe('the Export menu', () => {
  it('opens and closes with its button, which names what it controls', () => {
    const m = menu();
    expect(isOpen(m)).toBe(false);
    m.button.click();
    expect(isOpen(m)).toBe(true);
    expect(m.button.getAttribute('aria-controls')).toBe(m.panel.id);
    m.button.click();
    expect(isOpen(m)).toBe(false);
  });

  it('closes with Esc, back on its button', () => {
    const m = menu();
    m.button.click();
    m.get('.export-pdf').focus();
    m.get('.export-pdf').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(isOpen(m)).toBe(false);
    expect(document.activeElement).toBe(m.button);
  });

  it('goes through the choices with the arrows, and round', () => {
    const m = menu();
    m.button.click();
    m.button.focus();
    const stops = [m.get('.export-pdf'), m.get('.export-markdown'), m.button];
    const press = (key: string) =>
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    for (const stop of stops) {
      press('ArrowDown');
      expect(document.activeElement).toBe(stop);
    }
    press('ArrowUp');
    expect(document.activeElement).toBe(m.get('.export-markdown'));
  });

  it('closes on a click elsewhere and when the focus moves on, not on a click inside', () => {
    const m = menu();
    m.button.click();
    m.panel.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(isOpen(m)).toBe(true);
    m.other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(isOpen(m)).toBe(false);
    m.button.click();
    m.get('.export-markdown').focus();
    m.other.focus();
    expect(isOpen(m)).toBe(false);
  });

  it('saves the markdown under the title, and closes', () => {
    const m = menu();
    m.button.click();
    m.get('.export-markdown').click();
    expect(download).toHaveBeenCalledWith('# Doc\n', 'Doc');
    expect(print).not.toHaveBeenCalled();
    expect(isOpen(m)).toBe(false);
  });

  it('prints for a PDF, and says so aloud where the browser cannot', () => {
    const m = menu('id-ID');
    m.button.click();
    m.get('.export-pdf').click();
    expect(isOpen(m)).toBe(false);
    const status = m.get('[role="status"]');
    expect(status.textContent).toBe('');
    (print.mock.calls[0]?.[0] as () => void)();
    expect(status.textContent).toContain('tidak dapat membuat PDF');
    // Another try starts clean.
    m.get('.export-pdf').click();
    expect(status.textContent).toBe('');
  });
});
