import { describe, expect, it } from 'vitest';
import type { PastedLine } from '@/lib/ipc/data';
import { asOneLine, initialMode, plan, planSize, rowsOf, type PasteRow } from './pastePlan';

const line = (text: string, patch: Partial<PastedLine> = {}): PastedLine => ({
  text,
  title: text,
  dueDate: null,
  dueTime: null,
  step: false,
  done: false,
  ...patch,
});

const rows = (...lines: PastedLine[]) => rowsOf(lines);
const off = (list: PasteRow[], index: number) =>
  list.map((row, at) => (at === index ? { ...row, included: false } : row));

describe('pastePlan', () => {
  it('makes one task a line, with indented lines as steps of the line above', () => {
    const list = rows(line('Launch'), line('notes', { step: true }), line('Party'));
    expect(plan(list, 'tasks')).toEqual([
      { text: 'Launch', steps: ['notes'] },
      { text: 'Party', steps: [] },
    ]);
  });

  it('makes one task with every other line as a step', () => {
    const list = rows(line('Trip'), line('passport'), line('tickets', { step: true }));
    expect(plan(list, 'one')).toEqual([{ text: 'Trip', steps: ['passport', 'tickets'] }]);
  });

  it('leaves out lines ticked in the source until they are ticked here', () => {
    const list = rows(line('a'), line('b', { done: true }));
    expect(list.map((row) => row.included)).toEqual([true, false]);
    expect(plan(list, 'tasks')).toEqual([{ text: 'a', steps: [] }]);
  });

  it('turns a step into a task when its task is left out, and skips empty rows', () => {
    const list = off(rows(line('Launch'), line('notes', { step: true }), line('Party')), 0);
    expect(plan(list, 'tasks')).toEqual([
      { text: 'notes', steps: [] },
      { text: 'Party', steps: [] },
    ]);
    const blank = rows(line('a'), line('b')).map((row, at) =>
      at === 1 ? { ...row, text: '  ' } : row,
    );
    expect(plan(blank, 'tasks')).toEqual([{ text: 'a', steps: [] }]);
    expect(plan(off(off(rows(line('a'), line('b')), 0), 1), 'one')).toEqual([]);
  });

  it('counts tasks and steps', () => {
    expect(
      planSize([
        { text: 'a', steps: ['x', 'y'] },
        { text: 'b', steps: [] },
      ]),
    ).toEqual({
      tasks: 2,
      steps: 2,
    });
  });

  it('starts as one task with steps only when every other line is indented', () => {
    expect(initialMode(rows(line('a'), line('b', { step: true })))).toBe('one');
    expect(initialMode(rows(line('a'), line('b')))).toBe('tasks');
    expect(initialMode(rows(line('a')))).toBe('tasks');
  });

  it('joins a paste into one line', () => {
    expect(asOneLine(' one\r\n  two \n\nthree ')).toBe(' one two three ');
    expect(asOneLine('\n\nfirst\nsecond\n')).toBe('first second');
  });
});
