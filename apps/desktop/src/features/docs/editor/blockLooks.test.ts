import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockLooks } from './blockLooks';
import { codeBlocks } from './codeBlocks';
import { markdownSupport } from './markdownSupport';

let view: EditorView;
function open(doc: string, at = 0, hintWhenEmpty = false) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor: at },
      extensions: [
        markdownSupport(),
        codeBlocks,
        blockLooks(
          {
            language: 'Language',
            plain: 'Plain text',
            copy: 'Copy',
            copied: 'Copied',
            slash: 'Type /',
            heading: (level) => `Heading ${level}`,
          },
          hintWhenEmpty,
        ),
      ],
    }),
  });
  return view.contentDOM;
}
afterEach(() => view.destroy());
const lines = () => [...view.contentDOM.querySelectorAll('.cm-line')];
const hint = () => view.contentDOM.querySelector('.cm-md-hint')?.textContent ?? null;

describe('how blocks look', () => {
  it('has a head for the fence of code, and hides the other one', () => {
    const content = open('a\n\n```js\nlet a\n```\n\nb');
    expect(content.querySelector('select')).toHaveValue('javascript');
    expect(lines().map((line) => line.classList.contains('cm-md-fenced'))).toEqual([
      false,
      false,
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(lines()[4]?.textContent).toBe('');
  });

  it('writes the chosen language, and keeps one it does not know', () => {
    const content = open('```mermaid title=x\na\n```');
    const pick = content.querySelector('select');
    expect(pick).toHaveValue('mermaid');
    if (pick) pick.value = 'rust';
    pick?.dispatchEvent(new Event('change'));
    expect(view.state.doc.toString()).toBe('```rust title=x\na\n```');
  });

  it('copies the code alone', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const button = open('- x\n\n  ```\n  a\n    b\n  ```').querySelector('button');
    button?.click();
    expect(writeText).toHaveBeenCalledWith('a\n  b');
    await vi.waitFor(() => expect(button).toHaveTextContent('Copied'));
    vi.unstubAllGlobals();
  });

  it('draws bullets, a hollow one a step in, and none before a box', () => {
    open('- a\n  - b\n- [ ] c\n1. d', 0);
    expect(lines().map((line) => line.textContent)).toEqual(['• a', '  ◦ b', '[ ] c', '1. d']);
  });

  it('gives a hint on the empty line of the cursor only', () => {
    open('a\n\n\nb', 2);
    expect(view.contentDOM.querySelectorAll('.cm-md-hint')).toHaveLength(1);
    expect(hint()).toBe('Type /');
    view.dispatch({ selection: { anchor: 0 } });
    expect(hint()).toBeNull();
    view.destroy();
    open('## ', 3);
    expect(hint()).toBe('Heading 2');
    view.destroy();
    open('```\n\n```', 4);
    expect(hint()).toBeNull();
    view.destroy();
    open('');
    expect(hint()).toBeNull();
    view.destroy();
    open('', 0, true);
    expect(hint()).toBe('Type /');
  });
});
