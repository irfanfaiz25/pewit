import { EditorView } from '@codemirror/view';

/**
 * The look of the editor, from the design tokens (CSS variables), so Paper and Ink both work and
 * nothing here knows a color. Headings use the serif face like the rest of the app.
 */
type ThemeSpec = Parameters<typeof EditorView.theme>[0];

const page: ThemeSpec = {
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
    // As wide as the window and no wider. Without this a wide table (which is as wide as its
    // text) widens the whole text area, and the centred column drifts out of the window.
    width: '100%',
    minWidth: '0',
    flexShrink: '1',
  },
  // The text keeps a readable column, centred; a table grid may be wider than it (below).
  '.cm-line': {
    padding: '0 24px',
    maxWidth: '720px',
    boxSizing: 'border-box',
    marginInline: 'auto',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--accent-text)',
    borderLeftWidth: '2px',
    marginLeft: '-1px',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection':
    { backgroundColor: 'var(--accent-soft)' },

  // Find (D-151): the bar has its own look, and the matches stand out from the selection.
  '.cm-panels': { backgroundColor: 'transparent', color: 'inherit' },
  '.cm-panels-top': { borderBottom: 'none' },
  '.cm-searchMatch': { backgroundColor: 'var(--find-match)', borderRadius: '2px' },
  '.cm-searchMatch-selected, .cm-searchMatch-selected *': {
    backgroundColor: 'var(--find-current)',
    color: 'var(--find-ink)',
  },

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
  // A block of code (21C): a head in place of its fence, the code, and a foot. Drawn under the line, and seen through, so a
  // selection shows in it.
  '.cm-md-fenced': { position: 'relative', zIndex: '0', backgroundColor: 'transparent' },
  '.cm-line.cm-md-fenced': { paddingInline: 'calc(var(--block-inset, 24px) + 14px)' },
  '.cm-md-fenced::before': {
    content: '""',
    position: 'absolute',
    inset: '0 var(--block-inset, 24px)',
    zIndex: '-1',
    background: 'color-mix(in srgb, var(--ink-1) 7%, transparent)',
  },
  '.cm-md-fence-open::before': { borderRadius: '8px 8px 0 0' },
  '.cm-md-fence-close': { height: '10px', lineHeight: '10px', fontSize: '1px' },
  '.cm-md-code-end::before': { borderRadius: '0 0 8px 8px' },
  '.cm-md-code-head': {
    display: 'inline-flex',
    width: '100%',
    justifyContent: 'space-between',
    alignItems: 'center',
    verticalAlign: 'top',
    padding: '5px 0 3px',
    fontFamily: 'var(--font-sans)',
    fontSize: '11px',
    color: 'var(--ink-2)',
    userSelect: 'none',
  },
  '.cm-md-code-head select, .cm-md-code-head button': {
    appearance: 'none',
    height: '20px',
    border: '0',
    borderRadius: '5px',
    padding: '0 7px',
    background: 'transparent',
    font: 'inherit',
    color: 'inherit',
    cursor: 'default',
  },
  '.cm-md-code-head select': { marginLeft: '-7px' },
  '.cm-md-code-head button': { marginRight: '-7px' },
  '.cm-md-code-head select:hover, .cm-md-code-head button:hover': {
    backgroundColor: 'var(--bg-sunken)',
    color: 'var(--ink-1)',
  },
  '.cm-md-code-head select:focus-visible, .cm-md-code-head button:focus-visible': {
    outline: '2px solid var(--focus-ring)',
  },
  '.cm-md-bullet': { display: 'inline-block', minWidth: '0.75em', textAlign: 'center' },
  '.cm-md-hint': { color: 'var(--ink-3)', pointerEvents: 'none' },
  // The bar of a quote stands where the text starts, not beside the column.
  '.cm-md-quote': { color: 'var(--ink-2)', position: 'relative' },
  '.cm-line.cm-md-quote': { paddingLeft: 'calc(var(--block-inset, 24px) + 14px)' },
  '.cm-md-quote::after': {
    content: '""',
    position: 'absolute',
    insetBlock: '0',
    left: 'var(--block-inset, 24px)',
    width: '3px',
    background: 'var(--line-strong)',
  },
  // Secret text (D-200): dots or the value, with its buttons, in the line.
  '.cm-md-secret': {
    display: 'inline-flex',
    alignItems: 'center',
    maxWidth: '100%',
    verticalAlign: 'middle',
    border: '1px solid var(--line-default)',
    borderRadius: '7px',
    padding: '0 2px 0 7px',
    background: 'var(--bg-sunken)',
    fontFamily: 'var(--font-sans)',
    fontSize: '12px',
    fontWeight: '400',
    fontStyle: 'normal',
    lineHeight: '20px',
    color: 'var(--ink-1)',
    userSelect: 'none',
  },
  '.cm-md-secret svg': {
    flexShrink: '0',
    width: '11px',
    height: '11px',
    marginRight: '5px',
    fill: 'none',
    stroke: 'var(--ink-2)',
    strokeWidth: '2',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  },
  '.cm-md-secret code': {
    fontFamily: 'var(--font-mono)',
    marginRight: '4px',
    minWidth: '0',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  '.cm-md-secret button': {
    appearance: 'none',
    flexShrink: '0',
    height: '18px',
    border: '0',
    borderRadius: '5px',
    padding: '0 6px',
    background: 'transparent',
    font: 'inherit',
    lineHeight: '18px',
    color: 'var(--ink-2)',
    cursor: 'default',
  },
  '.cm-md-secret button:hover': { backgroundColor: 'var(--bg-raised)', color: 'var(--ink-1)' },
  '.cm-md-secret button:focus-visible': { outline: '2px solid var(--focus-ring)' },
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

  // A table the cursor is not in: a real grid. Wide tables scroll sideways instead of squeezing.
  '.cm-md-table-wrap': {
    overflowX: 'auto',
    width: 'max-content',
    maxWidth: 'calc(100% - 48px)',
    margin: '6px auto',
  },
  '.cm-md-table-grid': {
    borderCollapse: 'collapse',
    fontSize: '0.92em',
    lineHeight: '1.45',
    cursor: 'text',
  },
  '.cm-md-table-grid th, .cm-md-table-grid td': {
    border: '1px solid var(--line-default)',
    padding: '5px 10px',
    verticalAlign: 'top',
    textAlign: 'left',
    // Words stay whole: a narrow column grows instead of splitting a word.
    // The text area breaks words anywhere to wrap long lines; a table cell must not.
    overflowWrap: 'normal',
    wordBreak: 'normal',
    minWidth: '5em',
  },
  '.cm-md-table-grid th': { backgroundColor: 'var(--bg-sunken)', fontWeight: '600' },
  '.cm-md-table-grid .cm-md-align-right': { textAlign: 'right' },
  '.cm-md-table-grid .cm-md-align-center': { textAlign: 'center' },

  // Task lists: the box replaces `[ ]` / `[x]`; a done task is dimmed.
  '.cm-md-checkbox': {
    accentColor: 'var(--accent-fill)',
    margin: '0 0.5em 0 0',
    verticalAlign: '-0.1em',
    cursor: 'pointer',
  },
  '.cm-md-task-done': { color: 'var(--ink-2)' },
  '.cm-md-task-done .cm-md-checkbox': { opacity: '0.8' },
};

export const editorTheme = EditorView.theme(page);

/**
 * The same look for the editor inside a note card (D-070): the note's own 13px text, no side
 * margins or long bottom space, and a height that grows with the text up to a limit, then scrolls.
 */
const compact: ThemeSpec = {
  ...page,
  '&': { ...page['&'], height: 'auto', fontSize: '13px' },
  '.cm-scroller': {
    ...page['.cm-scroller'],
    lineHeight: '1.55',
    // A note card can ask for more room (`--note-min`, `--note-max`) without a new editor.
    minHeight: 'var(--note-min, 5.5em)',
    maxHeight: 'var(--note-max, 18em)',
  },
  '.cm-content': { ...page['.cm-content'], padding: '2px 0' },
  '.cm-line': { ...page['.cm-line'], padding: '0', maxWidth: 'none' },
  '.cm-content .cm-line': { '--block-inset': '0px' },
  '.cm-md-h1': { ...page['.cm-md-h1'], fontSize: '1.45em' },
  '.cm-md-h2': { ...page['.cm-md-h2'], fontSize: '1.25em' },
  '.cm-md-h3': { ...page['.cm-md-h3'], fontSize: '1.1em' },
  '.cm-md-table-wrap': { ...page['.cm-md-table-wrap'], maxWidth: '100%', margin: '4px 0' },
};

export const compactEditorTheme = EditorView.theme(compact);

/** The compact look filling a window of its own (a popped note): no height limit, it scrolls. */
export const paneEditorTheme = EditorView.theme({
  ...compact,
  '&': { ...compact['&'], height: '100%' },
  '.cm-scroller': { ...compact['.cm-scroller'], minHeight: '0', maxHeight: 'none' },
  '.cm-content': { ...compact['.cm-content'], padding: '4px 0 24px' },
});
