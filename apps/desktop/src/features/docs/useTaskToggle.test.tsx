import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Doc } from '@/lib/ipc/data';
import { useTaskToggle } from './useTaskToggle';

const doc = (hash: string): Doc => ({
  id: 'd1',
  spaceId: 's',
  title: 'Plan',
  path: 'plan.md',
  contentHash: hash,
  createdAt: 0,
  updatedAt: 0,
});

function setup(
  text: string,
  save: DataApi['docsSave'] = vi.fn(() => Promise.resolve(doc('h2'))),
) {
  const onSaved = vi.fn();
  const reload = vi.fn();
  const view = renderHook(
    ({ current }) =>
      useTaskToggle({ docsSave: save }, { doc: doc('h1'), text: current, onSaved, reload }),
    { initialProps: { current: text } },
  );
  return { ...view, save, onSaved, reload };
}

describe('useTaskToggle', () => {
  it('saves the one-character edit with the hash the doc was read with', async () => {
    const { result, save, onSaved } = setup('- [ ] a\n- [ ] b\n');
    await act(() => result.current.toggle(1));
    expect(save).toHaveBeenCalledWith('d1', '- [ ] a\n- [x] b\n', 'h1');
    expect(onSaved).toHaveBeenCalledWith(doc('h2'), '- [ ] a\n- [x] b\n');
    expect(result.current.canUndo).toBe(true);
  });

  it('undoes the last tick on the text as it is now', async () => {
    const { result, save, rerender } = setup('- [ ] a\n');
    await act(() => result.current.toggle(0));
    rerender({ current: '- [x] a\n' });
    await act(() => result.current.undo());
    expect(save).toHaveBeenLastCalledWith('d1', '- [ ] a\n', 'h1');
    expect(result.current.canUndo).toBe(false);
  });

  it('ignores a box inside a quote and one that is not there', async () => {
    const { result, save } = setup('> - [ ] quoted\n\n- [ ] real\n');
    await act(() => result.current.toggle(0));
    await act(() => result.current.toggle(9));
    expect(save).not.toHaveBeenCalled();
  });

  it('reads the doc again when another app changed it, and overwrites nothing', async () => {
    const refused = vi.fn(() => Promise.reject({ code: 'conflict', entity: 'doc' }));
    const { result, reload, onSaved } = setup('- [ ] a\n', refused);
    await act(() => result.current.toggle(0));
    expect(reload).toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(result.current.error).toEqual({ code: 'conflict', entity: 'doc' });
    expect(result.current.canUndo).toBe(false);
  });
});
