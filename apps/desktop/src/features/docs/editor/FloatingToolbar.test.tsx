import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { MarkdownEditor } from './MarkdownEditor';

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  // jsdom has no layout: every position gets the same box, well inside the window.
  vi.spyOn(EditorView.prototype, 'coordsAtPos').mockReturnValue({
    left: 100,
    right: 110,
    top: 200,
    bottom: 218,
  });
});

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

function setup(text: string, props: { floatingToolbar?: boolean } = {}) {
  const onChange = vi.fn();
  const onOuterKey = vi.fn();
  render(
    // A parent that listens for Esc, as the note editor does.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div onKeyDown={onOuterKey}>
      <MarkdownEditor
        initialText={text}
        onChange={onChange}
        label="Document text"
        taskLabel="Mark task"
        linkHint="Cmd+click"
        onOpenLink={() => {}}
        {...props}
      />
    </div>,
  );
  const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Document text' }));
  if (!view) throw new Error('no editor');
  return { view, onChange, onOuterKey };
}

function select(view: EditorView, from: number, to: number) {
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: from, head: to } });
  });
}

const toolbar = () => screen.findByRole('toolbar', { name: 'Format the selection' });

describe('the floating toolbar', () => {
  it('shows over a resting selection and not before', async () => {
    const { view } = setup('some words here');
    select(view, 5, 10);
    expect(screen.queryByRole('toolbar', { name: 'Format the selection' })).toBeNull();
    const bar = await toolbar();
    expect(bar).toBeVisible();
    for (const name of ['Bold', 'Italic', 'Strikethrough', 'Code', 'Link', 'Text style', 'Quote']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('formats the selection, stays open and shows the style as pressed', async () => {
    const { view } = setup('some words here');
    select(view, 5, 10);
    await toolbar();
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(view.state.doc.toString()).toBe('some **words** here');
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(view.state.doc.toString()).toBe('some words here');
  });

  it('hides while typing', async () => {
    const { view } = setup('some words here');
    select(view, 5, 10);
    await toolbar();
    act(() => view.dispatch({ changes: { from: 0, insert: 'x' } }));
    expect(screen.queryByRole('toolbar', { name: 'Format the selection' })).toBeNull();
  });

  it('closes on Esc without the Esc reaching the note around it', async () => {
    const { view, onOuterKey } = setup('some words here');
    select(view, 5, 10);
    await toolbar();
    fireEvent.keyDown(view.contentDOM, { key: 'Escape' });
    expect(screen.queryByRole('toolbar', { name: 'Format the selection' })).toBeNull();
    expect(onOuterKey).not.toHaveBeenCalled();
  });

  it('turns a heading on from the text style row', async () => {
    const { view } = setup('Goals for the week');
    select(view, 0, 5);
    await toolbar();
    await userEvent.click(screen.getByRole('button', { name: 'Text style' }));
    await userEvent.click(screen.getByRole('button', { name: 'Heading 2' }));
    expect(view.state.doc.toString()).toBe('## Goals for the week');
  });

  it('opens the link field with ⌘K and makes a link from a typed domain', async () => {
    const { view } = setup('see this site');
    select(view, 4, 8);
    fireEvent.keyDown(view.contentDOM, { key: 'k', metaKey: true });
    const field = await screen.findByRole('textbox', { name: 'Link address' });
    await userEvent.type(field, 'example.com{Enter}');
    expect(view.state.doc.toString()).toBe('see [this](https://example.com) site');
  });

  it('refuses an address that is not a web link and changes nothing', async () => {
    const { view } = setup('see this site');
    select(view, 4, 8);
    await toolbar();
    await userEvent.click(screen.getByRole('button', { name: 'Link' }));
    const field = screen.getByRole('textbox', { name: 'Link address' });
    await userEvent.type(field, 'javascript:alert(1){Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Use a web address');
    expect(view.state.doc.toString()).toBe('see this site');
  });

  it('moves the focus into the bar with ⌥F10', async () => {
    const { view } = setup('some words here');
    select(view, 5, 10);
    fireEvent.keyDown(view.contentDOM, { key: 'F10', altKey: true });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus());
  });

  it('does not show inside a code block, or when turned off', async () => {
    const { view } = setup('```\nlet a = 1\n```');
    select(view, 4, 9);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByRole('toolbar', { name: 'Format the selection' })).toBeNull();
  });

  it('is not drawn when the owner turns it off', async () => {
    const { view } = setup('some words here', { floatingToolbar: false });
    select(view, 5, 10);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.queryByRole('toolbar', { name: 'Format the selection' })).toBeNull();
  });
});
