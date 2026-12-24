// Print and "PDF" (D-146). The browser makes the PDF: nothing is sent and no library is needed. What this file adds
// is that the key of the link never reaches the paper or the file. Browsers write the page's address at the foot of
// every sheet, and a PDF keeps the address of every link; on this page both hold the key after the `#`.

import { jumpTarget } from './enhance';

/** How long a browser may take to say that it is printing, before the reader is told that it cannot. */
const ANSWER_MS = 1500;

/** Takes the key out of the address and of every link of the page. Returns what puts it all back. */
export function withoutKey(root: ParentNode): () => void {
  const { pathname, search, hash } = location;
  const key = hash.slice(1);
  if (key === '') return () => undefined;
  const links = [...root.querySelectorAll<HTMLAnchorElement>('a[href]')].flatMap((link) => {
    const href = link.getAttribute('href') ?? '';
    return href.includes(key) ? [{ link, href }] : [];
  });
  history.replaceState(history.state, '', pathname + search);
  for (const { link } of links) {
    // A link to a heading still works inside the PDF. One to another doc of the link has nowhere to go there.
    const target = jumpTarget(link);
    if (target === undefined) link.removeAttribute('href');
    else link.setAttribute('href', `#${target.id}`);
  }
  return () => {
    for (const { link, href } of links) link.setAttribute('href', href);
    history.replaceState(history.state, '', pathname + search + hash);
  };
}

let restore: (() => void) | null = null;

function prepare(): void {
  restore ??= withoutKey(document);
}

function finish(): void {
  restore?.();
  restore = null;
}

/** Keeps the key off the paper however the reader prints: the button, the menu or the keyboard. Called once. */
export function guardPrint(): void {
  window.addEventListener('beforeprint', prepare);
  window.addEventListener('afterprint', finish);
  // Where `afterprint` never comes, the first sign that the reader is back puts the address right again, so a
  // reload or a copied address still opens the doc.
  window.addEventListener('focus', finish);
  window.addEventListener('pointerdown', finish, true);
}

/** Opens the print window. `unavailable` is called where the browser has none (the ones inside other apps). */
export function printPage(unavailable: () => void): void {
  let answered = false;
  const answer = () => {
    answered = true;
  };
  window.addEventListener('beforeprint', answer, { once: true });
  try {
    window.print();
  } catch {
    // Told below, like a browser that does nothing.
  }
  setTimeout(() => {
    window.removeEventListener('beforeprint', answer);
    if (!answered) unavailable();
  }, ANSWER_MS);
}
