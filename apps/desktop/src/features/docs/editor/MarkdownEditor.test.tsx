import { EditorView } from '@codemirror/view';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { MarkdownEditor } from './MarkdownEditor';

// jsdom has no layout; CodeMirror measures text with these.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

describe('MarkdownEditor', () => {
  it('shows the text in a named, multi-line text area', () => {
    render(
      <MarkdownEditor
        initialText={'# Title\n\nbody'}
        onChange={() => {}}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />,
    );
    const area = screen.getByRole('textbox', { name: 'Document text' });
    expect(area).toHaveAttribute('aria-multiline', 'true');
    expect(area).toHaveTextContent('Title');
    expect(area).toHaveTextContent('body');
  });

  it('reports the whole text after each change, and not for the first render', () => {
    const onChange = vi.fn();
    render(
      <MarkdownEditor
        initialText="abc"
        onChange={onChange}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />,
    );
    expect(onChange).not.toHaveBeenCalled();
    const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Document text' }));
    if (!view) throw new Error('no editor');
    view.dispatch({ changes: { from: 3, insert: 'd' } });
    expect(onChange).toHaveBeenLastCalledWith('abcd');
    view.dispatch({ changes: { from: 0, to: 4, insert: '' } });
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('applies the live styling classes to the lines', () => {
    const { container } = render(
      <MarkdownEditor
        initialText={'# Title\n\ntext'}
        onChange={() => {}}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />,
    );
    expect(container.querySelector('.cm-md-h1')).not.toBeNull();
  });

  it('removes the editor when it is unmounted', () => {
    const { container, unmount } = render(
      <MarkdownEditor
        initialText="x"
        onChange={() => {}}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />,
    );
    expect(container.querySelector('.cm-editor')).not.toBeNull();
    unmount();
    expect(document.querySelector('.cm-editor')).toBeNull();
  });

  describe('task lists', () => {
    const props = {
      taskLabel: 'Mark task',
      linkHint: 'Cmd+click',
      onOpenLink: () => {},
      label: 'Document text',
    };

    it('draws a checkbox for each task, ticked for [x]', () => {
      const { container } = render(
        <MarkdownEditor initialText={'- [ ] a\n- [x] b'} onChange={() => {}} {...props} />,
      );
      const boxes = container.querySelectorAll<HTMLInputElement>('.cm-md-checkbox');
      expect(boxes).toHaveLength(2);
      expect([...boxes].map((box) => box.checked)).toEqual([false, true]);
      expect(boxes[0]).toHaveAttribute('aria-label', 'Mark task');
    });

    it('clicking a checkbox edits only that character and reports the text', () => {
      const onChange = vi.fn();
      const { container } = render(
        <MarkdownEditor initialText={'- [ ] a\n- [ ] b'} onChange={onChange} {...props} />,
      );
      const second = container.querySelectorAll('.cm-md-checkbox')[1];
      if (!second) throw new Error('no checkbox');
      fireEvent.mouseDown(second);
      expect(onChange).toHaveBeenLastCalledWith('- [ ] a\n- [x] b');
    });

    it('Ctrl/Cmd+Enter ticks the task on the cursor line, and does not eat Enter elsewhere', () => {
      const onChange = vi.fn();
      const { container } = render(
        <MarkdownEditor initialText={'- [ ] a\nplain'} onChange={onChange} {...props} />,
      );
      const content = container.querySelector('.cm-content');
      const view = content ? EditorView.findFromDOM(content as HTMLElement) : null;
      if (!content || !view) throw new Error('no editor');
      view.dispatch({ selection: { anchor: 2 } });
      fireEvent.keyDown(content, { key: 'Enter', keyCode: 13, ctrlKey: true });
      expect(onChange).toHaveBeenLastCalledWith('- [x] a\nplain');

      onChange.mockClear();
      view.dispatch({ selection: { anchor: 12 } });
      fireEvent.keyDown(content, { key: 'Enter', keyCode: 13, ctrlKey: true });
      // The default Cmd+Enter inserts a blank line: the key is not swallowed.
      expect(onChange).toHaveBeenCalled();
      expect(view.state.doc.toString()).toContain('plain');
    });
  });
});
