import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { COMMANDS } from './commands';
import { allMarked, toggleMarks, type InlineMark } from './inlineMarks';
import { markdownSupport } from './markdownSupport';

/** A state with `⟦` `⟧` around each selection. */
function at(text: string): EditorState {
  const ranges = [];
  let doc = '';
  let from = 0;
  for (const letter of text) {
    if (letter === '⟦') from = doc.length;
    else if (letter === '⟧') ranges.push(EditorSelection.range(from, doc.length));
    else doc += letter;
  }
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(ranges),
    extensions: [markdownSupport(), EditorState.allowMultipleSelections.of(true)],
  });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

const press = (state: EditorState, mark: InlineMark) => {
  const next = state.update(toggleMarks(state, mark)).state;
  ensureSyntaxTree(next, next.doc.length, 5000);
  return next;
};
const text = (state: EditorState) => state.doc.toString();
const strike = (marked: string) => text(press(at(marked), '~~'));

/** Each: the selection, what one press gives, and whether a second press gives back what was there. */
const ON: readonly (readonly [name: string, before: string, after: string])[] = [
  ['the list of the author', '⟦- list 1\n- list 2⟧', '- ~~list 1~~\n- ~~list 2~~'],
  ['one whole item', '⟦- a⟧', '- ~~a~~'],
  ['numbers', '⟦1. a\n2. b⟧', '1. ~~a~~\n2. ~~b~~'],
  ['tasks', '⟦- [ ] a\n- [x] b⟧', '- [ ] ~~a~~\n- [x] ~~b~~'],
  ['a list in a list', '⟦- a\n  - b\n    - c⟧', '- ~~a~~\n  - ~~b~~\n    - ~~c~~'],
  ['a quote', '⟦> a\n> b⟧', '> ~~a~~\n> ~~b~~'],
  ['a list in a quote', '⟦> - a\n> - b⟧', '> - ~~a~~\n> - ~~b~~'],
  ['headings', '⟦# a\n\n## b⟧', '# ~~a~~\n\n## ~~b~~'],
  ['paragraphs and blank lines', '⟦a\n\n\nb⟧', '~~a~~\n\n\n~~b~~'],
  ['lines of one paragraph', '⟦a\nb⟧', '~~a~~\n~~b~~'],
  ['from within a word to within another', '- on⟦e\n- t⟧wo', '- on~~e~~\n- ~~t~~wo'],
  ['spaces stay outside', 'x⟦ a ⟧y', 'x ~~a~~ y'],
  ['a space at the end of a line', '⟦- a \n- b⟧', '- ~~a~~ \n- ~~b~~'],
  ['a divider is left alone', '⟦a\n\n---\n\nb⟧', '~~a~~\n\n---\n\n~~b~~'],
  ['a heading with a line under it', '⟦a\n===\n\nb⟧', '~~a~~\n===\n\n~~b~~'],
  ['code is left alone', '⟦a\n\n```js\nlet b\n```\n\nc⟧', '~~a~~\n\n```js\nlet b\n```\n\n~~c~~'],
  ['a selection that ends in code', '⟦a\n\n```\nlet⟧ b\n```', '~~a~~\n\n```\nlet b\n```'],
  [
    'each cell of a table',
    '⟦| a | b |\n| --- | --- |\n| c d |  |⟧',
    '| ~~a~~ | ~~b~~ |\n| --- | --- |\n| ~~c d~~ |  |',
  ],
  ['bold in it goes along', '⟦- **a** b⟧', '- ~~**a** b~~'],
  ['bold that is cut', '**a ⟦b** c⟧', '**a ~~b~~** ~~c~~'],
  ['a link goes as a whole', 'a ⟦b [c](https://d.e)⟧', 'a ~~b [c](https://d.e)~~'],
  ['a word of a link', '[a ⟦b⟧](https://d.e)', '[a ~~b~~](https://d.e)'],
  ['a part of a link and more', '[a ⟦b](https://d.e) c⟧', '~~[a b](https://d.e) c~~'],
  ['a part of some code', 'a `b⟦c` d⟧', 'a ~~`bc` d~~'],
  ['a part of an address', 'https://a.b/⟦c d⟧', '~~https://a.b/c d~~'],
  ['two selections', '⟦a⟧ b ⟦c⟧', '~~a~~ b ~~c~~'],
];

describe('marks on each line', () => {
  it.each(ON)('%s', (_name, before, after) => {
    const state = at(before);
    const on = press(state, '~~');
    expect(text(on)).toBe(after);
    expect(allMarked(state, '~~')).toBe(false);
    expect(allMarked(on, '~~')).toBe(true);
  });

  it.each(ON)('and off again: %s', (_name, before) => {
    const state = at(before);
    expect(text(press(press(state, '~~'), '~~'))).toBe(text(state));
  });

  it('completes the others when only some lines have it', () => {
    expect(strike('⟦- ~~a~~\n- b⟧')).toBe('- ~~a~~\n- ~~b~~');
    expect(strike('⟦~~a~~ b⟧')).toBe('~~a b~~');
    expect(strike('~~a~~⟦b⟧')).toBe('~~ab~~');
  });

  it('takes it off a part, and leaves the rest', () => {
    expect(strike('~~a ⟦b⟧ c~~')).toBe('~~a~~ b ~~c~~');
    expect(strike('- ~~a~~\n- ⟦~~b~~⟧')).toBe('- ~~a~~\n- b');
    // One pair over two lines of a paragraph is Markdown.
    expect(strike('~~a\n⟦b~~⟧')).toBe('~~a~~\nb');
  });

  it('mends what one pair around a list left behind', () => {
    for (const before of ['~~⟦- a\n- b⟧~~', '⟦~~- a\n- b~~⟧']) {
      expect(strike(before)).toBe('- ~~a~~\n- ~~b~~');
    }
    expect(text(press(at('**⟦- a\n- b\n- c⟧**'), '**'))).toBe('- **a**\n- **b**\n- **c**');
    expect(strike('~~⟦a\n\nb⟧~~')).toBe('~~a~~\n\n~~b~~');
  });

  it('does nothing where there is nothing to style', () => {
    for (const before of ['⟦\n\n⟧', '⟦- ⟧a', 'a⟦  ⟧b', '```\n⟦a⟧\n```', '⟦---⟧']) {
      expect(strike(before)).toBe(text(at(before)));
      expect(allMarked(at(before), '~~')).toBe(false);
    }
  });

  it('uses a star within a word, where an underscore is a letter', () => {
    expect(text(press(at('a⟦b⟧c'), '_'))).toBe('a*b*c');
    expect(text(press(at('⟦- a\n- b⟧'), '_'))).toBe('- _a_\n- _b_');
    expect(text(press(at('a *⟦b⟧* c'), '_'))).toBe('a b c');
  });

  it('keeps the selection, its direction and one step of undo', () => {
    const one = press(at('a ⟦b⟧ c'), '~~').selection.main;
    expect([one.from, one.to]).toEqual([4, 5]);
    // Several lines are selected with their marks, so typing over them leaves none behind.
    const list = press(at('⟦- a\n- b⟧'), '~~');
    expect(list.sliceDoc(list.selection.main.from, list.selection.main.to)).toBe(
      '- ~~a~~\n- ~~b~~',
    );
    const back = EditorState.create({
      doc: '- a\n- b',
      selection: { anchor: 7, head: 0 },
      extensions: [markdownSupport()],
    });
    expect(press(back, '~~').selection.main.head).toBe(0);
  });

  it('shows a button as pressed only when every line has the style', () => {
    const active = (id: 'bold' | 'italic' | 'strike', marked: string) =>
      COMMANDS[id].isActive?.(at(marked));
    expect(active('strike', '⟦- ~~a~~\n- b⟧')).toBe(false);
    expect(active('strike', '⟦- ~~a~~\n- ~~b~~⟧')).toBe(true);
    expect(active('bold', '⟦**a** b⟧')).toBe(false);
    expect(active('italic', '⟦- _a_⟧')).toBe(true);
  });
});

/** What a reader sees: each letter (all are different) with the styles it has. */
function styles(source: string): Map<string, string> {
  const seen = new Map<string, string>();
  const on = new Set<string>();
  for (const block of new MarkdownIt().parse(source, {})) {
    for (const token of block.children ?? []) {
      if (token.nesting === 1) on.add(token.tag);
      if (token.nesting === -1) on.delete(token.tag);
      if (token.type === 'text' || token.type === 'code_inline') {
        for (const letter of token.content.replace(/\s/g, ''))
          seen.set(letter, [...on].sort().join(' '));
      }
    }
  }
  return seen;
}

const TAG = { '**': 'strong', _: 'em', '~~': 's' } as const;

describe('any selection, read by another Markdown reader', () => {
  /** The same numbers each time. */
  const random = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  it('changes the style of exactly the selected letters', () => {
    const next = random(22);
    const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T;
    const words = ['one', 'two', '**bold** a', 'a ~~gone~~', '_soft_ a', 'a', '**b _c_** a'];
    const heads = ['', '- ', '1. ', '- [ ] ', '> ', '## ', '  - '];
    let tried = 0;
    for (let round = 0; round < 3000; round += 1) {
      let letter = 0x4e00;
      const doc = Array.from({ length: 1 + Math.floor(next() * 4) }, () =>
        next() < 0.15 ? '' : `${pick(heads)}${pick(words)} ${pick(words)}`,
      )
        .join('\n')
        .replace(/[a-z]/g, () => String.fromCharCode((letter += 1)));
      const ends = [Math.floor(next() * doc.length), Math.floor(next() * (doc.length + 1))];
      const from = Math.min(...ends);
      const to = Math.max(...ends);
      const picked = new Set(doc.slice(from, to).match(/\p{L}/gu));
      if (picked.size === 0) continue;
      tried += 1;
      const mark = pick(['**', '_', '~~'] as const);
      let state = at(`${doc.slice(0, from)}⟦${doc.slice(from, to)}⟧${doc.slice(to)}`);
      for (let times = 0; times < 3; times += 1) {
        const wanted = styles(text(state));
        const off = allMarked(state, mark);
        for (const one of picked) {
          const tags = new Set(wanted.get(one)?.split(' ').filter(Boolean));
          if (off) tags.delete(TAG[mark]);
          else tags.add(TAG[mark]);
          wanted.set(one, [...tags].sort().join(' '));
        }
        const then = press(state, mark);
        const say = `${mark} ${JSON.stringify(text(state))} → ${JSON.stringify(text(then))}`;
        expect(Object.fromEntries(styles(text(then))), say).toEqual(Object.fromEntries(wanted));
        state = then;
      }
    }
    expect(tried).toBeGreaterThan(2000);
    // Thousands of rounds: more than the usual 5 seconds on a busy machine.
  }, 30_000);

  it('is quick on a long note', () => {
    const long = Array.from({ length: 5000 }, (_v, n) => `- item **${n}** and some words`).join(
      '\n',
    );
    const state = at(`⟦${long}⟧`);
    // Much less on a Mac at rest; the limit only finds work that grows with the square of the length.
    const start = performance.now();
    const next = state.update(toggleMarks(state, '~~')).state;
    expect(performance.now() - start).toBeLessThan(1000);
    expect(next.doc.line(5000).text).toBe('- ~~item **4999** and some words~~');
  });
});
