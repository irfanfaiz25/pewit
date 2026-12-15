import { EditorView } from '@codemirror/view';

/**
 * The look of the editor, from the design tokens (CSS variables), so Paper and Ink both work and
 * nothing here knows a color. Headings use the serif face like the rest of the app.
 */
export const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--ink-1)',
    backgroundColor: 'transparent',
    fontSize: '15px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-sans)',
    lineHeight: '1.65',
    overflow: 'auto',
  },
  '.cm-content': {
    caretColor: 'var(--accent-text)',
    padding: '8px 0 64px',
    maxWidth: '720px',
    margin: '0 auto',
  },
  '.cm-line': { padding: '0 24px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent-text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    { backgroundColor: 'var(--accent-soft)' },

  '.cm-md-h1': {
    fontFamily: 'var(--font-serif)',
    fontSize: '1.9em',
    fontWeight: '600',
    lineHeight: '1.3',
  },
  '.cm-md-h2': {
    fontFamily: 'var(--font-serif)',
    fontSize: '1.5em',
    fontWeight: '600',
    lineHeight: '1.35',
  },
  '.cm-md-h3': { fontFamily: 'var(--font-serif)', fontSize: '1.25em', fontWeight: '600' },
  '.cm-md-h4, .cm-md-h5, .cm-md-h6': { fontWeight: '600' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-code': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.92em',
    backgroundColor: 'var(--bg-sunken)',
    borderRadius: '4px',
    padding: '0 3px',
  },
  '.cm-md-codeblock': {
    fontFamily: 'var(--font-mono)',
    fontSize: '0.92em',
    backgroundColor: 'var(--bg-sunken)',
  },
  '.cm-md-quote': {
    color: 'var(--ink-2)',
    borderLeft: '3px solid var(--line-strong)',
    paddingLeft: '4px',
  },
  '.cm-md-link': { color: 'var(--accent-text)' },
  '.cm-md-url': { color: 'var(--ink-2)', textDecoration: 'underline' },
  '.cm-md-syntax': { color: 'var(--ink-3)' },
  '.cm-md-strike': { textDecoration: 'line-through', color: 'var(--ink-2)' },

  // Tables stay plain text: a fixed-width face keeps the columns in line.
  '.cm-md-table': { fontFamily: 'var(--font-mono)', fontSize: '0.9em' },
  '.cm-md-table-head': {
    fontWeight: '600',
    borderBottom: '1px solid var(--line-strong)',
  },

  // Task lists: the box replaces `[ ]` / `[x]`; a done task is dimmed.
  '.cm-md-checkbox': {
    accentColor: 'var(--accent-fill)',
    margin: '0 0.5em 0 0',
    verticalAlign: '-0.1em',
    cursor: 'pointer',
  },
  '.cm-md-task-done': { color: 'var(--ink-2)' },
  '.cm-md-task-done .cm-md-checkbox': { opacity: '0.8' },
});
