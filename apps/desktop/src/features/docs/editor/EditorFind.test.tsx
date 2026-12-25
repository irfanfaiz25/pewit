import { EditorView } from '@codemirror/view';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { MarkdownEditor, type EditorControl } from './MarkdownEditor';

function setup(text: string, variant: 'page' | 'compact' = 'page') {
  const onChange = vi.fn();
  const control = createRef<EditorControl>();
  const { container } = render(
    <MarkdownEditor
      ref={control}
      initialText={text}
      onChange={onChange}
      onOpenLink={() => {}}
      label="Text"
      taskLabel="Task"
      linkHint="Open"
      variant={variant}
    />,
  );
  const dom = container.querySelector<HTMLElement>('.cm-editor');
  const view = dom && EditorView.findFromDOM(dom);
  if (!view) throw new Error('no editor');
  const find = () => act(() => control.current?.find());
  return { view, find, onChange, control };
}
const field = () => screen.getByRole('textbox', { name: 'Find in this doc' });
const said = () => screen.getAllByRole('status').map((node) => node.textContent);

// jsdom has no layout; CodeMirror asks for it when it scrolls to a match.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

describe('find in the editor', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('goes to the first match while typing, then on with Enter, and starts again at the end', async () => {
    const { view, find, onChange } = setup('Plan one\n\nplan two\n\nplan three');
    find();
    await userEvent.type(field(), 'plan');
    expect(said()).toContain('1 of 3');
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 4 });
    await userEvent.keyboard('{Enter}');
    expect(said()).toContain('2 of 3');
    await userEvent.keyboard('{Enter}{Enter}');
    expect(said()).toContain('1 of 3');
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    expect(said()).toContain('3 of 3');
    await userEvent.keyboard('{Meta>}g{/Meta}');
    expect(said()).toContain('1 of 3');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('looks for what is selected, and gives the focus back to the text on Esc', async () => {
    const { view, find } = setup('one two one');
    act(() => view.dispatch({ selection: { anchor: 0, head: 3 } }));
    find();
    expect(field()).toHaveValue('one');
    expect(said()).toContain('1 of 2');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('search')).toBeNull();
    expect(view.hasFocus).toBe(true);
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 3 });
  });

  it('takes the text as it is and counts again when the text changes', async () => {
    const { view, find } = setup('a.b axb');
    find();
    await userEvent.type(field(), 'a.b');
    expect(said()).toContain('1 of 1');
    act(() => view.dispatch({ changes: { from: 7, insert: ' a.b' } }));
    expect(said()).toContain('1 of 2');
  });

  it('is not in a note', () => {
    const { find } = setup('one', 'compact');
    find();
    expect(screen.queryByRole('search')).toBeNull();
  });
});
