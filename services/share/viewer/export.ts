// The "Export" menu under the title (D-146): the doc as a PDF or as Markdown, both made in this browser.

import { downloadMarkdown } from './download';
import { printPage } from './print';

export interface ExportStrings {
  export: string;
  exportPdf: string;
  exportPdfHint: string;
  exportMarkdown: string;
  exportMarkdownHint: string;
  /** Said where the browser cannot print. */
  exportNoPrint: string;
}

/** What the menu exports. */
export interface ExportSource {
  strings: ExportStrings;
  /** The text, or what makes it when it is asked for. */
  markdown: string | (() => string);
  title: string;
  /** What has to be there before printing (pictures), and what is said meanwhile. */
  ready?: { wait: () => Promise<void>; saying: string };
}

const PANEL_ID = 'export-panel';

function choice(name: string, hint: string, className: string, run: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  const title = document.createElement('span');
  title.className = 'name';
  title.textContent = name;
  const line = document.createElement('span');
  line.className = 'hint';
  line.textContent = hint;
  button.append(title, line);
  button.addEventListener('click', run);
  return button;
}

/** A button that shows the choices, and the choices. Esc, a click elsewhere or moving on closes it. */
export function buildExport(options: ExportSource): HTMLElement {
  const { strings, markdown, title, ready } = options;
  const box = document.createElement('div');
  box.className = 'export';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'export-button';
  button.textContent = strings.export;
  button.setAttribute('aria-controls', PANEL_ID);

  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.className = 'export-panel';

  const status = document.createElement('p');
  status.className = 'export-status';
  status.setAttribute('role', 'status');

  const outside = (event: Event) => {
    if (!(event.target instanceof Node && box.contains(event.target))) show(false);
  };
  const show = (open: boolean): void => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) document.addEventListener('pointerdown', outside);
    else document.removeEventListener('pointerdown', outside);
  };
  const choose = (run: () => void) => () => {
    show(false);
    button.focus();
    status.textContent = '';
    run();
  };

  button.addEventListener('click', () => show(panel.hidden === true));
  box.addEventListener('keydown', (event) => {
    if (panel.hidden === true) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      show(false);
      button.focus();
    }
    // The arrows go through the choices too: Safari's Tab skips buttons unless the reader changed a setting.
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const stops = [button, ...panel.querySelectorAll('button')];
    const at = stops.findIndex((stop) => stop === document.activeElement);
    stops[(at + step + stops.length) % stops.length]?.focus();
  });
  box.addEventListener('focusout', (event) => {
    // Focus that goes nowhere (a click on the panel itself, another window) leaves it open.
    if (event.relatedTarget instanceof Node && !box.contains(event.relatedTarget)) show(false);
  });

  panel.append(
    choice(
      strings.exportPdf,
      strings.exportPdfHint,
      'export-pdf',
      choose(() => {
        const print = () =>
          printPage(() => {
            status.textContent = strings.exportNoPrint;
          });
        if (!ready) return print();
        status.textContent = ready.saying;
        void ready.wait().then(() => {
          status.textContent = '';
          print();
        });
      }),
    ),
    choice(
      strings.exportMarkdown,
      strings.exportMarkdownHint,
      'export-markdown',
      choose(() => downloadMarkdown(typeof markdown === 'string' ? markdown : markdown(), title)),
    ),
  );
  show(false);
  box.append(button, panel, status);
  return box;
}
