import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './renderMarkdown';
import { isTicked, taskSources, toggleTaskLine } from './taskToggle';

describe('taskSources', () => {
  it('lists every box the page shows, in order, with its line', () => {
    const text = '# Plan\n\n- [ ] one\n- [x] two\n\n1. [ ] three\n';
    expect(taskSources(text)).toEqual([
      { line: 2, quoted: false },
      { line: 3, quoted: false },
      { line: 5, quoted: false },
    ]);
  });

  it('matches the boxes the reading view renders, one for one', () => {
    const text =
      '- [ ] a\n  - [x] nested\n    - [ ] deeper\n\n> - [ ] quoted\n\n```\n- [ ] code\n```\n\n    - [ ] indented code\n';
    const page = document.createElement('div');
    page.innerHTML = renderMarkdown(text);
    expect(page.querySelectorAll('input[type="checkbox"]')).toHaveLength(taskSources(text).length);
  });

  it('never lists a task inside a code block, and flags one inside a quote', () => {
    const text =
      '```md\n- [ ] in code\n```\n\n> - [ ] in a quote\n>\n> > - [x] deeper quote\n\n- [ ] real\n';
    expect(taskSources(text)).toEqual([
      { line: 4, quoted: true },
      { line: 6, quoted: true },
      { line: 8, quoted: false },
    ]);
  });

  it('follows nested lists to the right line', () => {
    const text = '- [ ] parent\n  - [ ] child\n    - [x] grandchild\n- [ ] next\n';
    expect(taskSources(text).map((source) => source.line)).toEqual([0, 1, 2, 3]);
  });

  it('counts lines the same way in a CRLF file', () => {
    const text = '# T\r\n\r\n- [ ] one\r\n- [ ] two\r\n';
    expect(taskSources(text).map((source) => source.line)).toEqual([2, 3]);
  });
});

describe('toggleTaskLine', () => {
  it('changes only the character inside the brackets', () => {
    expect(toggleTaskLine('- [ ] write\n- [ ] ship\n', 1)).toBe('- [ ] write\n- [x] ship\n');
    expect(toggleTaskLine('- [x] write', 0)).toBe('- [ ] write');
    expect(toggleTaskLine('* [X] a', 0)).toBe('* [ ] a');
    expect(toggleTaskLine('10) [ ] a', 0)).toBe('10) [x] a');
    expect(toggleTaskLine('    - [ ] nested', 0)).toBe('    - [x] nested');
  });

  it('keeps CRLF and lone CR line endings exactly', () => {
    expect(toggleTaskLine('a\r\n- [ ] b\r\nc\r\n', 1)).toBe('a\r\n- [x] b\r\nc\r\n');
    expect(toggleTaskLine('a\r- [ ] b\r', 1)).toBe('a\r- [x] b\r');
  });

  it('does nothing when the line is not a task any more (the file changed)', () => {
    expect(toggleTaskLine('- plain\n', 0)).toBeNull();
    expect(toggleTaskLine('> - [ ] quoted', 0)).toBeNull();
    expect(toggleTaskLine('- [ ] a', 5)).toBeNull();
    expect(toggleTaskLine('', 0)).toBeNull();
  });

  it('says whether a line is ticked', () => {
    expect(isTicked('- [x] a\n- [ ] b', 0)).toBe(true);
    expect(isTicked('- [x] a\n- [ ] b', 1)).toBe(false);
    expect(isTicked('text', 0)).toBeNull();
  });
});
