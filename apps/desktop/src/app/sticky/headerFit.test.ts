import { describe, expect, it } from 'vitest';
import { ACTION_SLOT, visibleActions } from './headerFit';

describe('visibleActions', () => {
  it('shows every action when there is room, or before the header is measured', () => {
    expect(visibleActions(ACTION_SLOT * 6, 6)).toBe(6);
    expect(visibleActions(0, 6)).toBe(6);
  });

  it('keeps one slot for the more button when they do not all fit', () => {
    expect(visibleActions(ACTION_SLOT * 5, 6)).toBe(4);
    expect(visibleActions(ACTION_SLOT * 2 + 10, 6)).toBe(1);
  });

  it('folds everything into the more button when there is almost no room', () => {
    expect(visibleActions(ACTION_SLOT, 6)).toBe(0);
    expect(visibleActions(5, 6)).toBe(0);
  });
});
