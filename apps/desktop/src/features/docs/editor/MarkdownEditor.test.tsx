import { EditorView } from '@codemirror/view';
import { render, screen } from '@testing-library/react';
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
      <MarkdownEditor initialText={'# Title\n\nbody'} onChange={() => {}} label="Document text" />,
    );
    const area = screen.getByRole('textbox', { name: 'Document text' });
    expect(area).toHaveAttribute('aria-multiline', 'true');
    expect(area).toHaveTextContent('Title');
    expect(area).toHaveTextContent('body');
  });

  it('reports the whole text after each change, and not for the first render', () => {
    const onChange = vi.fn();
    render(<MarkdownEditor initialText="abc" onChange={onChange} label="Document text" />);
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
      <MarkdownEditor initialText={'# Title\n\ntext'} onChange={() => {}} label="Document text" />,
    );
    expect(container.querySelector('.cm-md-h1')).not.toBeNull();
  });

  it('removes the editor when it is unmounted', () => {
    const { container, unmount } = render(
      <MarkdownEditor initialText="x" onChange={() => {}} label="Document text" />,
    );
    expect(container.querySelector('.cm-editor')).not.toBeNull();
    unmount();
    expect(document.querySelector('.cm-editor')).toBeNull();
  });
});
