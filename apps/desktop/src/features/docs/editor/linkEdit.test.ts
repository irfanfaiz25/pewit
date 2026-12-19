import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { applyLink, linkAround, normalizeLink, removeLink } from './linkEdit';
import { markdownSupport } from './markdownSupport';

function at(doc: string, from: number, to = from) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.range(from, to),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

describe('normalizeLink', () => {
  it('keeps web addresses, mailto and #headings', () => {
    expect(normalizeLink('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(normalizeLink(' http://x.org ')).toBe('http://x.org');
    expect(normalizeLink('mailto:me@example.com')).toBe('mailto:me@example.com');
    expect(normalizeLink('#how-to-read')).toBe('#how-to-read');
  });

  it('adds https to a bare domain and encodes what would break the link', () => {
    expect(normalizeLink('example.com/docs')).toBe('https://example.com/docs');
    expect(normalizeLink('https://x.org/a b(c)')).toBe('https://x.org/a%20b%28c%29');
  });

  it('refuses other schemes, words and empty input', () => {
    expect(normalizeLink('javascript:alert(1)')).toBeNull();
    expect(normalizeLink('file:///etc/passwd')).toBeNull();
    expect(normalizeLink('hello')).toBeNull();
    expect(normalizeLink('   ')).toBeNull();
    expect(normalizeLink('#')).toBeNull();
  });
});

describe('applying a link', () => {
  it('wraps the selected text and keeps the text selected', () => {
    const state = at('see this site', 4, 8);
    const next = state.update(applyLink(state, 'https://x.org')).state;
    expect(next.doc.toString()).toBe('see [this](https://x.org) site');
    const { from, to } = next.selection.main;
    expect(next.sliceDoc(from, to)).toBe('this');
  });

  it('changes the address of the link the selection is in', () => {
    const state = at('see [this](https://old.org) site', 5, 9);
    expect(linkAround(state)?.url).toBe('https://old.org');
    const next = state.update(applyLink(state, 'https://new.org')).state;
    expect(next.doc.toString()).toBe('see [this](https://new.org) site');
  });

  it('removes a link and keeps its text', () => {
    const state = at('see [this](https://old.org) site', 5, 9);
    const spec = removeLink(state);
    expect(spec).not.toBeNull();
    expect(state.update(spec ?? {}).state.doc.toString()).toBe('see this site');
    expect(removeLink(at('plain', 1, 3))).toBeNull();
  });
});
