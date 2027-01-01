import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Behind } from './Behind';

const view = (opened: string | null) => (
  <>
    <Behind hidden={opened !== null} opened={opened}>
      <ul data-testid="list">
        <li>
          <button type="button" data-todo-title="t1">
            First
          </button>
        </li>
        <li>
          <button type="button" data-open-todo={'odd"id'}>
            Second
          </button>
        </li>
      </ul>
    </Behind>
    <input aria-label="Elsewhere" />
  </>
);

describe('Behind', () => {
  it('has the list at the same height and the row focused when it is back', () => {
    const { rerender } = render(view(null));
    const list = screen.getByTestId('list');
    list.scrollTop = 120;
    fireEvent.scroll(list);
    rerender(view('t1'));
    // Out of sight and out of reach, but still there.
    expect(screen.getByTestId('list')).toBe(list);
    // What a browser does with a list that is not shown.
    list.scrollTop = 0;
    fireEvent.scroll(list);
    rerender(view(null));
    expect(list.scrollTop).toBe(120);
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
  });

  it('finds a row whose id has signs of a selector in it', () => {
    const { rerender } = render(view('odd"id'));
    rerender(view(null));
    expect(screen.getByRole('button', { name: 'Second' })).toHaveFocus();
  });

  it('leaves the focus where something else took it', () => {
    const { rerender } = render(view('t1'));
    screen.getByRole('textbox', { name: 'Elsewhere' }).focus();
    rerender(view(null));
    expect(screen.getByRole('textbox', { name: 'Elsewhere' })).toHaveFocus();
  });
});
