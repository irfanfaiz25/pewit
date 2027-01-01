import { Prec, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type Command,
  type DecorationSet,
} from '@codemirror/view';
import { standIn } from '@/features/docs/editor/leaving';
import { makeSecret, secretMaker } from '@/features/docs/editor/secretCommand';
import { DOTS, referencesIn, withoutSecrets } from './references';

/** How long a value stays in sight. */
export const SHOWN_MS = 10_000;

export interface SecretLabels {
  secret: string;
  show: string;
  hide: string;
  copy: string;
}

export interface SecretActions {
  /** "Make secret" was asked for. */
  make: Command;
  /** The value, or null when it could not be read (which was said already). */
  read: (id: string) => Promise<string | null>;
  copy: (id: string) => void;
  /** Calls back when nobody sees the screen any more. */
  onAway: (callback: () => void) => () => void;
}

/** A secret was just made in this text. */
export const secretAdded = StateEffect.define<string>();
const shownSet = StateEffect.define<{ id: string; value: string } | null>();

/** The ids that are secrets here. */
const known = StateField.define<ReadonlySet<string>>({
  create: () => new Set(),
  update: (ids, transaction) =>
    transaction.effects.reduce(
      (all, effect) => (effect.is(secretAdded) ? new Set([...all, effect.value]) : all),
      ids,
    ),
});

/** The one that is shown now. */
const shown = StateField.define<{ id: string; value: string } | null>({
  create: () => null,
  update: (value, transaction) =>
    transaction.effects.reduce((now, effect) => (effect.is(shownSet) ? effect.value : now), value),
});

export const knownSecrets = (state: EditorState) => state.field(known);

const SVG = 'http://www.w3.org/2000/svg';

/** The lock of the icon set, for a part of the text that React does not draw. */
function lock() {
  const icon = document.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute(
    'd',
    'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7 11V7a5 5 0 0 1 10 0v4',
  );
  icon.append(path);
  return icon;
}

interface ChipContext {
  labels: SecretLabels;
  toggle: (view: EditorView, id: string) => void;
  copy: (id: string) => void;
}

/** A secret in its line: a lock, dots or the value, "Show" and "Copy". */
class Chip extends WidgetType {
  constructor(
    readonly id: string,
    readonly value: string | null,
    readonly context: ChipContext,
  ) {
    super();
  }

  override eq(other: Chip) {
    return other.id === this.id && other.value === this.value;
  }

  override ignoreEvent() {
    return true;
  }

  override toDOM(view: EditorView) {
    const { labels, toggle, copy } = this.context;
    const chip = document.createElement('span');
    chip.className = 'cm-md-secret';
    chip.contentEditable = 'false';
    chip.setAttribute('role', 'group');
    chip.setAttribute('aria-label', labels.secret);
    const button = (words: string, action: () => void) => {
      const made = document.createElement('button');
      made.type = 'button';
      made.textContent = words;
      // A press does not take the cursor out of the text.
      made.addEventListener('mousedown', (event) => event.preventDefault());
      made.addEventListener('click', action);
      return made;
    };
    const id = () => chip.dataset.secret ?? '';
    chip.append(
      lock(),
      document.createElement('code'),
      button(labels.show, () => toggle(view, id())),
      button(labels.copy, () => copy(id())),
    );
    this.updateDOM(chip);
    return chip;
  }

  /** Showing one keeps its buttons, and so the keyboard where it is. */
  override updateDOM(chip: HTMLElement) {
    chip.dataset.secret = this.id;
    const words = chip.querySelector('code');
    const show = chip.querySelector('button');
    if (words) words.textContent = this.value ?? DOTS;
    if (show) {
      const { labels } = this.context;
      show.textContent = this.value === null ? labels.show : labels.hide;
    }
    return true;
  }
}

/** Shows one value for a moment. */
function revealer(actions: SecretActions) {
  return ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | undefined;
      private stop: (() => void) | undefined;
      private gone = false;
      private reading = false;

      constructor(readonly view: EditorView) {}

      async toggle(id: string) {
        // macOS may be asking already: a second press must not ask again after a no.
        if (this.reading) return;
        const before = this.view.state.field(shown)?.id;
        this.hide();
        if (before === id) return;
        // From before the value is asked for: the screen may go while it is on its way.
        let away = false;
        this.stop = actions.onAway(() => {
          away = true;
          this.hide();
        });
        this.reading = true;
        const value = await actions.read(id);
        this.reading = false;
        if (value === null || away || this.gone) {
          this.release();
          return;
        }
        this.view.dispatch({ effects: shownSet.of({ id, value }) });
        this.timer = setTimeout(() => this.hide(), SHOWN_MS);
      }

      hide() {
        this.release();
        if (this.view.state.field(shown)) this.view.dispatch({ effects: shownSet.of(null) });
      }

      release() {
        clearTimeout(this.timer);
        this.stop?.();
        this.stop = undefined;
      }

      destroy() {
        this.gone = true;
        this.release();
      }
    },
  );
}

/**
 * Copied text says dots. Put back into the same note it is the secret again, so one can be moved; anywhere else the dots
 * are all there is.
 */
function travelling(): Extension {
  let last: { said: string; meant: string } | null = null;
  const remember = (_event: Event, view: EditorView) => {
    const { state } = view;
    const { main } = state.selection;
    const line = state.doc.lineAt(main.head);
    // Without a selection the editor copies the line.
    const meant = main.empty ? line.text : state.sliceDoc(main.from, main.to);
    const said = withoutSecrets(meant, state.field(known));
    last = said === meant ? null : { said, meant };
    return false;
  };
  return [
    EditorView.domEventHandlers({ copy: remember, cut: remember, dragstart: remember }),
    EditorView.clipboardOutputFilter.of((text, state) => withoutSecrets(text, state.field(known))),
    EditorView.clipboardInputFilter.of((text) => {
      if (!last || text.replace(/\r\n?/g, '\n').trimEnd() !== last.said.trimEnd()) return text;
      return text.endsWith('\n') && !last.meant.endsWith('\n') ? `${last.meant}\n` : last.meant;
    }),
    standIn.of((text, state) => withoutSecrets(text, state.field(known))),
  ];
}

/** Secret text in the editor of a note (D-200). */
export function secretText(
  ids: readonly string[],
  labels: SecretLabels,
  actions: SecretActions,
): Extension {
  const reveal = revealer(actions);
  const context: ChipContext = {
    labels,
    toggle: (view, id) => void view.plugin(reveal)?.toggle(id),
    copy: actions.copy,
  };
  const draw = (state: EditorState): DecorationSet => {
    const now = state.field(shown);
    return Decoration.set(
      referencesIn(state.doc.toString(), state.field(known)).map(({ id, from, to }) =>
        Decoration.replace({
          widget: new Chip(id, now?.id === id ? now.value : null, context),
        }).range(from, to),
      ),
    );
  };
  const chips = StateField.define<DecorationSet>({
    create: draw,
    update: (value, { docChanged, startState, state }) =>
      docChanged ||
      startState.field(known) !== state.field(known) ||
      startState.field(shown) !== state.field(shown)
        ? draw(state)
        : value,
    provide: (field) => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of((view) => view.state.field(field)),
    ],
  });
  return [
    known.init(() => new Set(ids)),
    shown,
    chips,
    reveal,
    travelling(),
    secretMaker.of(actions.make),
    Prec.high(keymap.of([{ key: 'Mod-Shift-h', run: makeSecret, preventDefault: true }])),
  ];
}
