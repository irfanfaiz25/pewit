import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';
import { handleLinkClick, jumpToHeading, linkAt, safeWebUrl } from './links';
import { markdownSupport } from './markdownSupport';

function stateOf(text: string) {
  const state = EditorState.create({ doc: text, extensions: [markdownSupport()] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

describe('safeWebUrl', () => {
  it('accepts absolute http and https addresses', () => {
    expect(safeWebUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeWebUrl('http://example.com')).toBe('http://example.com/');
    expect(safeWebUrl('  HTTPS://Example.com  ')).toBe('https://example.com/');
  });

  it('refuses everything else', () => {
    for (const bad of [
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'x-apple.systempreferences:foo',
      'mailto:a@b.c',
      'revamp-api-changes.md',
      '../notes.md',
      '//example.com',
      '',
      null,
    ]) {
      expect(safeWebUrl(bad), String(bad)).toBeNull();
    }
  });
});

describe('linkAt', () => {
  const text =
    'see [the site](https://example.com/x) and <https://auto.example> or https://bare.example ok';

  it('finds the address from the text of a link, from its brackets and from the address itself', () => {
    const state = stateOf(text);
    for (const pos of [
      text.indexOf('the site'),
      text.indexOf('[the'),
      text.indexOf('https://example'),
    ]) {
      expect(linkAt(state, pos)).toBe('https://example.com/x');
    }
  });

  it('finds the address of an <autolink> and of a bare address', () => {
    const state = stateOf(text);
    expect(linkAt(state, text.indexOf('auto.example'))).toBe('https://auto.example');
    expect(linkAt(state, text.indexOf('bare.example'))).toBe('https://bare.example');
  });

  it('finds nothing in plain text', () => {
    const state = stateOf(text);
    expect(linkAt(state, 1)).toBeNull();
    expect(linkAt(state, text.length)).toBeNull();
  });

  it('gives a relative link as written, so the caller can refuse it', () => {
    const state = stateOf('[doc](other.md)');
    expect(linkAt(state, 2)).toBe('other.md');
    expect(safeWebUrl(linkAt(state, 2))).toBeNull();
  });

  it('finds nothing for a link without an address', () => {
    expect(linkAt(stateOf('[just brackets] here'), 3)).toBeNull();
  });
});

describe('handleLinkClick', () => {
  const text = 'see [site](https://example.com) and [file](file:///etc/passwd) and [doc](other.md)';
  const state = stateOf(text);

  function click(
    at: number | null,
    mods: { metaKey?: boolean; ctrlKey?: boolean; button?: number } = {},
  ) {
    const open = vi.fn();
    const preventDefault = vi.fn();
    const handled = handleLinkClick(
      {
        button: 0,
        metaKey: false,
        ctrlKey: false,
        clientX: 0,
        clientY: 0,
        preventDefault,
        ...mods,
      },
      { state, posAtCoords: () => at },
      open,
    );
    return { handled, open, preventDefault };
  }

  it('opens a web link on Cmd+click and on Ctrl+click', () => {
    for (const mods of [{ metaKey: true }, { ctrlKey: true }]) {
      const { handled, open, preventDefault } = click(text.indexOf('site'), mods);
      expect(handled).toBe(true);
      expect(open).toHaveBeenCalledWith('https://example.com/');
      expect(preventDefault).toHaveBeenCalled();
    }
  });

  it('leaves a plain click and other buttons to the editor', () => {
    expect(click(text.indexOf('site')).handled).toBe(false);
    expect(click(text.indexOf('site'), { metaKey: true, button: 2 }).handled).toBe(false);
  });

  it('never opens a file, app or relative link, even with Cmd', () => {
    for (const word of ['file', 'doc']) {
      const { handled, open } = click(text.indexOf(`[${word}]`) + 2, { metaKey: true });
      expect(handled, word).toBe(false);
      expect(open).not.toHaveBeenCalled();
    }
  });

  it('does nothing off the text or on plain words', () => {
    expect(click(null, { metaKey: true }).handled).toBe(false);
    expect(click(1, { metaKey: true }).handled).toBe(false);
  });
});

describe('links to a heading of the same doc', () => {
  const text = '# Top\n\nsee [part two](#part-two) and [nowhere](#nope)\n\n## Part two\n\nbody\n';
  const state = stateOf(text);

  function click(at: number, jump: (anchor: string) => boolean) {
    const open = vi.fn();
    const preventDefault = vi.fn();
    const handled = handleLinkClick(
      { button: 0, metaKey: true, ctrlKey: false, clientX: 0, clientY: 0, preventDefault },
      { state, posAtCoords: () => at },
      open,
      jump,
    );
    return { handled, open, preventDefault };
  }

  it('goes to the heading on Cmd+click, and never opens a window for it', () => {
    const jump = vi.fn(() => true);
    const { handled, open, preventDefault } = click(text.indexOf('part two]') + 2, jump);
    expect(jump).toHaveBeenCalledWith('#part-two');
    expect(handled).toBe(true);
    expect(preventDefault).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves the click alone when no heading has that name', () => {
    const { handled, preventDefault } = click(text.indexOf('nowhere') + 2, () => false);
    expect(handled).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('moves the cursor to the heading line and scrolls it into view', () => {
    const dispatch = vi.fn();
    const focus = vi.fn();
    expect(jumpToHeading({ state, dispatch, focus }, '#part-two')).toBe(true);
    expect(dispatch).toHaveBeenCalledWith({
      selection: { anchor: text.indexOf('## Part two') },
      scrollIntoView: true,
    });
    expect(focus).toHaveBeenCalled();
    expect(jumpToHeading({ state, dispatch, focus }, '#nope')).toBe(false);
  });
});
