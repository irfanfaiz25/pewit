import { markdown } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { buildDecorations } from './liveMarkdown';

/** What `buildDecorations` needs of a view, without a browser: the state and the visible range. */
function decorate(text: string) {
  const state = EditorState.create({ doc: text, extensions: [markdown()] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const view = {
    state,
    visibleRanges: [{ from: 0, to: state.doc.length }],
  } as unknown as EditorView;
  const found: { from: number; to: number; cls: string; line: boolean }[] = [];
  const set = buildDecorations(view);
  set.between(0, state.doc.length, (from, to, value) => {
    const spec = value.spec as { class?: string };
    found.push({ from, to, cls: spec.class ?? '', line: from === to });
  });
  return { found, text };
}

const has = (found: ReturnType<typeof decorate>['found'], cls: string, slice?: [number, number]) =>
  found.some((d) => d.cls === cls && (!slice || (d.from === slice[0] && d.to === slice[1])));

describe('live markdown styling', () => {
  it('styles headings by level, and dims the # marks', () => {
    const { found } = decorate('# Big\n\n## Smaller\n');
    expect(has(found, 'cm-md-h1')).toBe(true);
    expect(has(found, 'cm-md-h2')).toBe(true);
    expect(has(found, 'cm-md-syntax', [0, 1])).toBe(true);
  });

  it('styles bold, italic and inline code over exactly their text', () => {
    const text = 'a **bold** and *it* and `code`';
    const { found } = decorate(text);
    expect(has(found, 'cm-md-strong', [2, 10])).toBe(true);
    expect(has(found, 'cm-md-em', [15, 19])).toBe(true);
    expect(has(found, 'cm-md-code', [24, 30])).toBe(true);
  });

  it('styles every line of a quote and of a fenced code block', () => {
    const { found } = decorate('> one\n> two\n\n```\ncode\nmore\n```\n');
    expect(found.filter((d) => d.cls === 'cm-md-quote' && d.line)).toHaveLength(2);
    expect(
      found.filter((d) => d.cls === 'cm-md-codeblock' && d.line).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('styles links and their address', () => {
    const { found } = decorate('see [site](https://example.com)');
    expect(has(found, 'cm-md-link')).toBe(true);
    expect(has(found, 'cm-md-url')).toBe(true);
  });

  it('styles list markers as syntax', () => {
    const { found } = decorate('- one\n- two\n');
    expect(found.filter((d) => d.cls === 'cm-md-syntax')).toHaveLength(2);
  });

  it('adds nothing to plain text and an empty document', () => {
    expect(decorate('just words\n').found).toEqual([]);
    expect(decorate('').found).toEqual([]);
  });

  it('does not repeat a line class when two nodes start on the same line', () => {
    const { found } = decorate('> # quoted heading\n');
    const quotes = found.filter((d) => d.cls === 'cm-md-quote');
    expect(quotes).toHaveLength(1);
  });
});
