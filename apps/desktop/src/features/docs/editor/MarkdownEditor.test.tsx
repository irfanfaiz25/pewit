import { EditorView } from '@codemirror/view';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createRef } from 'react';
import { setMarkdownMarks } from '@/lib/editorPrefs';
import { bulletList } from './formatting';
import { MarkdownEditor, type EditorControl } from './MarkdownEditor';

// jsdom has no layout; CodeMirror measures text with these.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

afterEach(() => setMarkdownMarks('editing'));

describe('MarkdownEditor', () => {
  it('follows the Markdown marks setting while it is open', () => {
    render(
      <MarkdownEditor
        initialText="**bold** text"
        onChange={() => {}}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />,
    );
    const area = screen.getByRole('textbox', { name: 'Document text' });
    // The cursor starts at the bold word, so its stars show.
    expect(area.textContent).toContain('**bold**');
    act(() => setMarkdownMarks('never'));
    expect(area.textContent).not.toContain('**');
    act(() => setMarkdownMarks('editing'));
    expect(area.textContent).toContain('**bold**');
  });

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

  describe('tables', () => {
    const props = {
      taskLabel: 'Mark task',
      linkHint: 'Cmd+click',
      onOpenLink: () => {},
      label: 'Document text',
    };
    const doc = 'intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\noutro';

    it('shows a grid while the cursor is elsewhere, and the text while it is in the table', () => {
      const { container } = render(
        <MarkdownEditor initialText={doc} onChange={() => {}} {...props} />,
      );
      expect(container.querySelector('.cm-md-table-grid')).not.toBeNull();
      expect(container).not.toHaveTextContent('|---|---|');

      const view = EditorView.findFromDOM(container.querySelector('.cm-content') as HTMLElement);
      if (!view) throw new Error('no editor');
      view.dispatch({ selection: { anchor: doc.indexOf('| 1') + 2 } });
      expect(container.querySelector('.cm-md-table-grid')).toBeNull();
      expect(container).toHaveTextContent('|---|---|');

      view.dispatch({ selection: { anchor: 0 } });
      expect(container.querySelector('.cm-md-table-grid')).not.toBeNull();
    });

    it('clicking the grid puts the cursor in the table and shows its text', () => {
      const { container } = render(
        <MarkdownEditor initialText={doc} onChange={() => {}} {...props} />,
      );
      const grid = container.querySelector('.cm-md-table-wrap');
      if (!grid) throw new Error('no grid');
      fireEvent.mouseDown(grid);
      expect(container.querySelector('.cm-md-table-grid')).toBeNull();
      expect(container).toHaveTextContent('| a | b |');
    });

    it('never changes the text just by drawing or hiding the grid', () => {
      const onChange = vi.fn();
      const { container } = render(
        <MarkdownEditor initialText={doc} onChange={onChange} {...props} />,
      );
      const view = EditorView.findFromDOM(container.querySelector('.cm-content') as HTMLElement);
      if (!view) throw new Error('no editor');
      view.dispatch({ selection: { anchor: doc.indexOf('| 1') } });
      view.dispatch({ selection: { anchor: 0 } });
      expect(onChange).not.toHaveBeenCalled();
      expect(view.state.sliceDoc()).toBe(doc);
    });
  });

  describe('line breaks', () => {
    const props = {
      taskLabel: 'Mark task',
      linkHint: 'Cmd+click',
      onOpenLink: () => {},
      label: 'Document text',
    };

    function change(text: string) {
      const onChange = vi.fn();
      const { container } = render(
        <MarkdownEditor initialText={text} onChange={onChange} {...props} />,
      );
      const view = EditorView.findFromDOM(container.querySelector('.cm-content') as HTMLElement);
      if (!view) throw new Error('no editor');
      view.dispatch({ changes: { from: 0, insert: 'X' } });
      return onChange.mock.lastCall?.[0] as string;
    }

    it('keeps the Windows line breaks of a file when it is saved', () => {
      expect(change('one\r\ntwo\r\nthree\r\n')).toBe('Xone\r\ntwo\r\nthree\r\n');
    });

    it('keeps old Mac line breaks too, and the usual ones stay as they are', () => {
      expect(change('one\rtwo\r')).toBe('Xone\rtwo\r');
      expect(change('one\ntwo\n')).toBe('Xone\ntwo\n');
      expect(change('')).toBe('X');
    });

    it('keeps text without a final line break as it is', () => {
      expect(change('one\r\ntwo')).toBe('Xone\r\ntwo');
    });
  });

  describe('layout guards (jsdom has no layout, so the rules themselves are checked)', () => {
    const rules = () =>
      [...document.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n');
    const props = {
      taskLabel: 'Mark task',
      linkHint: 'Cmd+click',
      onOpenLink: () => {},
      label: 'Document text',
    };

    it('keeps the text area as wide as the window, however wide a table is', () => {
      render(<MarkdownEditor initialText="x" onChange={() => {}} {...props} />);
      // Without these a wide table widens the whole text area and the centred column leaves the window.
      expect(rules()).toMatch(/\.cm-content[^{]*\{[^}]*width:\s*100%/);
      expect(rules()).toMatch(/\.cm-content[^{]*\{[^}]*min-width:\s*0/);
    });

    it('keeps whole words in table cells even though the text area wraps anywhere', () => {
      render(<MarkdownEditor initialText="x" onChange={() => {}} {...props} />);
      expect(rules()).toMatch(/\.cm-md-table-grid td[^{]*\{[^}]*word-break:\s*normal/);
    });
  });

  const open = (initialText: string) => {
    render(
      <MarkdownEditor
        initialText={initialText}
        onChange={() => {}}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
      />,
    );
    const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Document text' }));
    if (!view) throw new Error('no editor');
    return view;
  };

  it('draws its own cursor, so it can always be seen', () => {
    open('# Title\n\n');
    expect(document.querySelector('.cm-cursorLayer')).not.toBeNull();
  });

  it('starts writing under the title of a new doc, and at the top of any other', () => {
    const fresh = open('# Plan\n\n');
    expect(fresh.state.selection.main.head).toBe(fresh.state.doc.length);
    document.body.innerHTML = '';
    const existing = open('# Plan\n\nsome text already\n');
    expect(existing.state.selection.main.head).toBe(0);
    document.body.innerHTML = '';
    const windows = open('# Plan\r\n\r\n');
    // A Windows line break is one position, not two: the cursor is at the end, not outside.
    expect(windows.state.selection.main.head).toBe(windows.state.doc.length);
  });

  it('has the focus when it opens', () => {
    const view = open('text');
    expect(view.hasFocus).toBe(true);
  });
});

describe('MarkdownEditor control and keys (D-070)', () => {
  const props = {
    taskLabel: 'Mark task',
    linkHint: 'Cmd+click',
    onOpenLink: () => {},
    label: 'Document text',
  };

  function viewOf(container: HTMLElement) {
    const content = container.querySelector('.cm-content');
    const view = content ? EditorView.findFromDOM(content as HTMLElement) : null;
    if (!content || !view) throw new Error('no editor');
    return { content, view };
  }

  it('Ctrl/Cmd+B makes the selection bold', () => {
    const onChange = vi.fn();
    const { container } = render(
      <MarkdownEditor initialText="a word" onChange={onChange} {...props} />,
    );
    const { content, view } = viewOf(container);
    view.dispatch({ selection: { anchor: 2, head: 6 } });
    fireEvent.keyDown(content, { key: 'b', keyCode: 66, ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith('a **word**');
  });

  it('Cmd+Enter submits instead of ticking a task when the owner asks for it', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const { container } = render(
      <MarkdownEditor initialText="- [ ] a" onChange={onChange} onSubmit={onSubmit} {...props} />,
    );
    const { content, view } = viewOf(container);
    view.dispatch({ selection: { anchor: 3 } });
    fireEvent.keyDown(content, { key: 'Enter', keyCode: 13, ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('runs commands and reads the selection through its ref', () => {
    const control = createRef<EditorControl>();
    const onChange = vi.fn();
    const { container } = render(
      <MarkdownEditor ref={control} initialText="one" onChange={onChange} {...props} />,
    );
    const { view } = viewOf(container);
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    expect(control.current?.selectedText()).toBe('one');
    control.current?.run(bulletList);
    expect(onChange).toHaveBeenLastCalledWith('- one');
  });

  it('leaves the focus alone when takeFocus is off', () => {
    const { container } = render(
      <MarkdownEditor initialText="text" takeFocus={false} onChange={() => {}} {...props} />,
    );
    expect(viewOf(container).view.hasFocus).toBe(false);
  });
});
