import { syntaxTree } from '@codemirror/language';
import type { Extension, Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  LANGUAGES,
  codeBlockAt,
  codeBlocksIn,
  codeText,
  languageNamed,
  setLanguage,
} from './codeBlocks';
import { leaving } from './leaving';
import { ITEM } from './lines';

/** The words blocks are drawn with, already translated. */
export interface BlockLabels {
  language: string;
  plain: string;
  copy: string;
  copied: string;
  /** On an empty line with the cursor. */
  slash: string;
  heading: (level: number) => string;
}

/** How long "Copied" stays. */
const COPIED_MS = 1200;

/** The head of a code block, in place of its opening fence: the language, and "Copy". */
class CodeHead extends WidgetType {
  constructor(
    readonly lang: string,
    readonly labels: BlockLabels,
  ) {
    super();
  }

  override eq(other: CodeHead) {
    return other.lang === this.lang && other.labels === this.labels;
  }

  override ignoreEvent() {
    return true;
  }

  override toDOM(view: EditorView) {
    const { labels } = this;
    const block = () => codeBlockAt(view.state, view.posAtDOM(box));
    const box = document.createElement('span');
    box.className = 'cm-md-code-head';
    box.contentEditable = 'false';

    const pick = document.createElement('select');
    pick.setAttribute('aria-label', labels.language);
    // The file may say `js`: that is JavaScript, and stays written as it is until another one is chosen.
    const known = languageNamed(this.lang);
    const add = (value: string, text: string) => pick.add(new Option(text, value));
    add('', labels.plain);
    for (const name of LANGUAGES) add(name, name);
    if (this.lang && !known) add(this.lang, this.lang);
    pick.value = known ?? this.lang;
    pick.addEventListener('change', () => {
      const found = block();
      if (found && !view.state.readOnly) {
        view.dispatch(setLanguage(view.state, found, pick.value));
      }
      view.focus();
    });

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = labels.copy;
    // A press does not take the cursor out of the text.
    copy.addEventListener('mousedown', (event) => event.preventDefault());
    copy.addEventListener('click', () => {
      const found = block();
      if (!found) return;
      void navigator.clipboard.writeText(leaving(view.state, codeText(view.state, found))).then(
        () => {
          copy.textContent = labels.copied;
          setTimeout(() => (copy.textContent = labels.copy), COPIED_MS);
        },
        () => undefined,
      );
    });
    box.append(pick, copy);
    return box;
  }
}

class Bullet extends WidgetType {
  constructor(readonly inner: boolean) {
    super();
  }
  override eq(other: Bullet) {
    return other.inner === this.inner;
  }
  override toDOM() {
    const dot = document.createElement('span');
    dot.className = 'cm-md-bullet';
    dot.textContent = this.inner ? '◦' : '•';
    return dot;
  }
}

class Hint extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: Hint) {
    return other.text === this.text;
  }
  override toDOM() {
    const hint = document.createElement('span');
    hint.className = 'cm-md-hint';
    hint.textContent = this.text;
    hint.setAttribute('aria-hidden', 'true');
    return hint;
  }
}

const DOT = Decoration.replace({ widget: new Bullet(false) });
const INNER_DOT = Decoration.replace({ widget: new Bullet(true) });
const GONE = Decoration.replace({});

interface Built {
  all: DecorationSet;
  atomic: DecorationSet;
}

/** What is drawn for the blocks on screen. The text itself never changes. */
export function buildBlocks(
  view: Pick<EditorView, 'state' | 'visibleRanges'>,
  labels: BlockLabels,
  hintWhenEmpty = false,
): Built {
  const { state } = view;
  const { doc } = state;
  const all: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const replace = (range: Range<Decoration>) => {
    all.push(range);
    atomic.push(range);
  };
  // A block is drawn once, also when it is on both sides of a gap.
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    const firstLine = doc.lineAt(from).number;
    const lastLine = doc.lineAt(to).number;
    for (const block of codeBlocksIn(state, from, to)) {
      const end = block.close ?? block.last;
      for (let n = Math.max(block.open, firstLine); n <= Math.min(end, lastLine); n += 1) {
        if (seen.has(n)) continue;
        seen.add(n);
        const line = doc.line(n);
        let look = 'cm-md-fenced';
        if (n === block.open) look += ' cm-md-fence-open';
        if (n === block.close) look += ' cm-md-fence-close';
        if (n === end) look += ' cm-md-code-end';
        all.push(Decoration.line({ class: look }).range(line.from));
        if (n === block.open) {
          const widget = new CodeHead(block.lang, labels);
          replace(Decoration.replace({ widget }).range(line.from, line.to));
        } else if (n === block.close && line.to > line.from)
          replace(GONE.range(line.from, line.to));
      }
    }
    syntaxTree(state).iterate({
      from,
      to,
      enter: (ref) => {
        if (ref.name !== 'ListMark') return;
        const line = doc.lineAt(ref.from);
        const item = ITEM.exec(line.text);
        const mark = item?.[2] ?? '';
        // Only a mark that stands first in its line: in a quote the marks are left as they are.
        if (!item || /\d/.test(mark) || line.from + (item[1]?.length ?? 0) !== ref.from) return;
        // The box of a task says it already.
        if (item[4]) replace(GONE.range(ref.from, ref.to + (item[3]?.length ?? 0)));
        else replace((item[1] ? INNER_DOT : DOT).range(ref.from, ref.to));
      },
    });
  }
  const { main } = state.selection;
  if (main.empty && (doc.length > 0 || hintWhenEmpty) && !codeBlockAt(state, main.head)) {
    const line = doc.lineAt(main.head);
    const level = /^(#{1,3}) $/.exec(line.text)?.[1]?.length;
    const text = !line.text ? labels.slash : level ? labels.heading(level) : null;
    if (text) all.push(Decoration.widget({ widget: new Hint(text), side: 1 }).range(line.to));
  }
  return { all: Decoration.set(all, true), atomic: Decoration.set(atomic, true) };
}

/** Draws code blocks, bullets and the hints on an empty line (21C). */
export function blockLooks(labels: BlockLabels, hintWhenEmpty: boolean): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      built: Built;
      constructor(view: EditorView) {
        this.built = buildBlocks(view, labels, hintWhenEmpty);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.built = buildBlocks(update.view, labels, hintWhenEmpty);
        }
      }
    },
    { decorations: (value) => value.built.all },
  );
  return [
    plugin,
    EditorView.atomicRanges.of((view) => view.plugin(plugin)?.built.atomic ?? Decoration.none),
  ];
}
