import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

/** Added to the editor while the person is working in it; shows the drawn cursor. */
export const TYPING_CLASS = 'cm-pw-typing';

/**
 * Keeps the cursor visible (15A, D-099). The editor draws its own cursor (`drawSelection`), and
 * CodeMirror shows it only while `document.hasFocus()` is true. In Pewit that can be false while
 * keys still reach the text (the notch and sticky panels are non-activating panels), and the editor
 * does not look again when a window becomes active, so the cursor went missing until the next
 * change. Two fixes:
 *
 * - A key or a press in the text marks the editor as being worked in, which shows the cursor
 *   whatever `hasFocus` says; leaving the text or the window ends it.
 * - When the window becomes active or visible, the editor re-reads its focus at once.
 */
export function caretFocus(): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      typing = false;
      // An empty update makes the editor compare its focus with what it last drew.
      private readonly refresh = () => this.view.dispatch({});
      private readonly leave = () => this.set(false);
      private readonly visible = () => {
        if (document.visibilityState === 'visible') this.refresh();
        else this.set(false);
      };
      private timer: number | undefined;

      constructor(readonly view: EditorView) {
        window.addEventListener('focus', this.refresh);
        window.addEventListener('blur', this.leave);
        document.addEventListener('visibilitychange', this.visible);
      }

      /** Marks the editor as worked in when it really holds the focus. */
      engage() {
        if (this.view.root.activeElement === this.view.contentDOM) this.set(true);
      }

      /** After a press the focus moves only once the event is handled. */
      engageSoon() {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.engage(), 0);
      }

      set(value: boolean) {
        if (this.typing === value) return;
        this.typing = value;
        this.view.dispatch({});
      }

      destroy() {
        window.clearTimeout(this.timer);
        window.removeEventListener('focus', this.refresh);
        window.removeEventListener('blur', this.leave);
        document.removeEventListener('visibilitychange', this.visible);
      }
    },
    {
      eventHandlers: {
        keydown() {
          this.engage();
        },
        pointerdown() {
          this.engageSoon();
        },
        blur() {
          this.set(false);
        },
      },
    },
  );

  return [
    plugin,
    EditorView.editorAttributes.of((view) =>
      view.plugin(plugin)?.typing ? { class: TYPING_CLASS } : null,
    ),
    EditorView.baseTheme({
      [`&.${TYPING_CLASS} > .cm-scroller > .cm-cursorLayer`]: {
        animation: 'steps(1) cm-blink 1.2s infinite',
      },
      [`&.${TYPING_CLASS} > .cm-scroller > .cm-cursorLayer .cm-cursor`]: { display: 'block' },
    }),
  ];
}
