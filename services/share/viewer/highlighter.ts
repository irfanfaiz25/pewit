// Loads the highlighter after the page is shown, and only for a doc that has a block with a language. In the
// built page the highlighter is a file of its own (named by `scripts/build-viewer.mjs`); it makes no request unless
// it is needed, and it comes from this origin like everything else. In tests it is imported directly.

declare const __HIGHLIGHT_URL__: string | undefined;

/** True when the article has a fenced block that names a language. */
export function hasLanguageBlocks(root: ParentNode): boolean {
  return root.querySelector('pre > code[class*="language-"]') !== null;
}

/** Highlights the code of `root`. Never throws: a doc that cannot be highlighted is still readable. */
export async function highlightLater(root: ParentNode): Promise<void> {
  if (!hasLanguageBlocks(root)) return;
  try {
    const module =
      typeof __HIGHLIGHT_URL__ === 'string'
        ? ((await import(/* @vite-ignore */ __HIGHLIGHT_URL__)) as typeof import('./highlight'))
        : await import('./highlight');
    await module.highlightAll(root);
  } catch {
    // Offline after the page loaded, or a blocked file: the code stays plain.
  }
}
