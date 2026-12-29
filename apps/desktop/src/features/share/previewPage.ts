import viewerCss from '@viewer/viewer.css?raw';
import findingsCss from '@viewer/findings.css?raw';
import { findingsView, parseFindings } from '@viewer/findings';
import { docView, docsOf, listView, previewOf, type PreviewMarks } from '@viewer/page';
import { stringsFor } from '@viewer/strings';

/**
 * The shared page's stylesheet for a shadow root: what it says of the whole page (`:root`, `body`) is said of the
 * preview's wrapper (`.page`) and what it says of `#app` of the one inside it, so it styles the preview and nothing
 * else of the app. The theme goes on the wrapper as `data-theme`, as the page puts it on `:root`.
 */
export function scopedViewerCss(css: string = viewerCss): string {
  return css
    .replace(/:root/g, '.page')
    .replace(/(^|[\s,}])body(?=\s*[,{])/g, '$1.page')
    .replace(/#app\b/g, '.page-inner');
}

export interface PreviewPage {
  /** What a reader will not get, all docs together. */
  marks: PreviewMarks;
  /** How many docs the link holds (1 for a note or a list). */
  docs: number;
  /** Draws doc `position` (or the list) into `root`, replacing what was there. */
  draw: (root: ShadowRoot, position: number, go: (position: number) => void) => void;
}

/**
 * The preview of a payload (the exact text a link would carry, from `share_preview`), built by the shared page's
 * own code (`services/share/viewer/page.ts`), in the app's language. Null when the text is not a payload.
 */
export function previewPage(
  text: string,
  language: string,
  /** The picture of a finding, by the name it has in the payload (its own id, before a link exists). */
  picture: (name: string) => Promise<string>,
): PreviewPage | null {
  const t = stringsFor(language);
  const here = { pathname: '', hash: '' };
  const style = scopedViewerCss();

  const mount = (root: ShadowRoot, head: HTMLElement, article: HTMLElement) => {
    const sheet = document.createElement('style');
    sheet.textContent = style;
    const page = document.createElement('div');
    page.className = 'page';
    const theme = document.documentElement.dataset.theme;
    if (theme) page.dataset.theme = theme;
    const inner = document.createElement('div');
    inner.className = 'page-inner';
    const layout = document.createElement('div');
    layout.className = 'layout';
    layout.append(head, article);
    inner.append(layout);
    page.append(inner);
    root.replaceChildren(sheet, page);
  };

  const findings = parseFindings(text);
  if (findings) {
    return {
      marks: { images: 0, diagrams: 0, unlinked: 0 },
      docs: 1,
      draw: (root) => {
        const { head, article } = findingsView(findings, { language, load: picture });
        mount(root, head, article);
        root.querySelector('style')?.append(findingsCss);
      },
    };
  }
  const read = previewOf(text, t);
  if (read === null) return null;
  const { payload, marks } = read;
  if (payload.kind === 'todos') {
    return {
      marks,
      docs: 1,
      draw: (root) => {
        // Ticks in the preview are not kept: no storage.
        const { head, article } = listView(payload, { t, language, storage: null, tickId: '' });
        mount(root, head, article);
      },
    };
  }
  const docs = docsOf(payload);
  return {
    marks,
    docs: docs.length,
    draw: (root, position, go) => {
      const { head, article } = docView(docs, position, {
        sharedAt: payload.sharedAt,
        t,
        language,
        here,
        go,
      });
      mount(root, head, article);
    },
  };
}
