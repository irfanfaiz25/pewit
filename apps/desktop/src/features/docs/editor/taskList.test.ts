import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { toggleTaskAt } from './taskList';

/** Applies the edit and returns the new text, or null when the line is not a task. */
function toggle(text: string, pos: number): string | null {
  const state = EditorState.create({ doc: text });
  const spec = toggleTaskAt(state, pos);
  return spec ? state.update(spec).state.doc.toString() : null;
}

describe('toggleTaskAt', () => {
  it('ticks an open task and unticks a done one, changing one character', () => {
    expect(toggle('- [ ] write\n', 4)).toBe('- [x] write\n');
    expect(toggle('- [x] write\n', 4)).toBe('- [ ] write\n');
    expect(toggle('- [X] write\n', 0)).toBe('- [ ] write\n');
  });

  it('works for every list marker and for indented, nested tasks', () => {
    expect(toggle('* [ ] a', 0)).toBe('* [x] a');
    expect(toggle('+ [ ] a', 0)).toBe('+ [x] a');
    expect(toggle('1. [ ] a', 0)).toBe('1. [x] a');
    expect(toggle('10) [ ] a', 0)).toBe('10) [x] a');
    expect(toggle('    - [ ] nested', 0)).toBe('    - [x] nested');
  });

  it('only touches the line asked for', () => {
    const text = '- [ ] one\n- [ ] two\n- [ ] three';
    expect(toggle(text, 12)).toBe('- [ ] one\n- [x] two\n- [ ] three');
  });

  it('does nothing on a line that is not a task', () => {
    expect(toggle('- plain item', 0)).toBeNull();
    expect(toggle('[ ] no list marker', 0)).toBeNull();
    expect(toggle('text with [ ] inside', 0)).toBeNull();
    expect(toggle('- [] empty box', 0)).toBeNull();
    expect(toggle('- [maybe] later', 0)).toBeNull();
    expect(toggle('', 0)).toBeNull();
  });
});
