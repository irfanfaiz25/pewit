import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DropdownMenu } from './DropdownMenu';
import { menuPlacement } from './menuPlace';

function setup(checked?: string) {
  const picks: string[] = [];
  const items = ['one', 'two', 'three'].map((key) => ({
    key,
    label: `Item ${key}`,
    onSelect: () => picks.push(key),
    checked: checked === undefined ? undefined : checked === key,
  }));
  render(
    <DropdownMenu label="Choices" items={items} id="trigger">
      Choose ▾
    </DropdownMenu>,
  );
  return picks;
}

describe('DropdownMenu', () => {
  it('is a button with a menu: named, closed first, linked to its id', async () => {
    setup();
    const button = screen.getByRole('button', { name: 'Choices' });
    expect(button).toHaveAttribute('id', 'trigger');
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).toBeNull();
    await userEvent.click(button);
    expect(screen.getByRole('menu', { name: 'Choices' })).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
  });

  it('opens on the first item, picks with Enter, closes and gives the focus back', async () => {
    const picks = setup();
    screen.getByRole('button', { name: 'Choices' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Item one' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(picks).toEqual(['two']);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Choices' })).toHaveFocus();
  });

  it('wraps around with the arrows and jumps with Home and End', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Choices' }));
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Item three' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Item one' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Item three' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'Item one' })).toHaveFocus();
  });

  it('gives an item the focus only once the menu can be seen', async () => {
    // A browser does not focus what is hidden (jsdom does), so the moment is what is checked.
    const seen: string[] = [];
    const onFocus = (event: FocusEvent) => {
      const menu = (event.target as HTMLElement).closest<HTMLElement>('[role="menu"]');
      if (menu) seen.push(menu.style.visibility);
    };
    document.addEventListener('focusin', onFocus);
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Choices' }));
    document.removeEventListener('focusin', onFocus);
    expect(seen).toEqual(['']);
  });

  it('closes with Escape (focus back) and with a click elsewhere', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Choices' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Choices' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Choices' }));
    await userEvent.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('shows a set of choices as radio items and opens on the chosen one', async () => {
    const picks = setup('two');
    await userEvent.click(screen.getByRole('button', { name: 'Choices' }));
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(screen.getByRole('menuitemradio', { name: 'Item two' })).toHaveFocus();
    await userEvent.click(items[2] as HTMLElement);
    expect(picks).toEqual(['three']);
  });

  it('does nothing while disabled', async () => {
    render(
      <DropdownMenu label="Choices" items={[]} disabled>
        x
      </DropdownMenu>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Choices' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('hands its button to a caller that wants to move the focus there', () => {
    const ref = vi.fn();
    render(
      <DropdownMenu label="Choices" items={[]} buttonRef={ref}>
        x
      </DropdownMenu>,
    );
    expect(ref).toHaveBeenCalledWith(expect.any(HTMLButtonElement));
  });
});

describe('DropdownMenu second level', () => {
  function nested() {
    const picks: string[] = [];
    render(
      <DropdownMenu
        label="Actions"
        items={[
          { key: 'star', label: 'Star', hint: 'S', onSelect: () => picks.push('star') },
          {
            key: 'move',
            label: 'Move to…',
            items: [
              { key: 'home', label: 'Home', onSelect: () => picks.push('home') },
              { key: 'work', label: 'Work', onSelect: () => picks.push('work') },
            ],
          },
          {
            key: 'filter',
            label: 'Starred only',
            checked: true,
            checkbox: true,
            separatorBefore: true,
            onSelect: () => picks.push('filter'),
          },
        ]}
      >
        More
      </DropdownMenu>,
    );
    return picks;
  }

  it('opens a second level in place, goes back with Left, and picks from it', async () => {
    const picks = nested();
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('separator')).toBeInTheDocument();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Starred only' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.keyboard('{ArrowDown}{ArrowRight}');
    expect(screen.getByRole('menu', { name: 'Move to…' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Home' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('menu', { name: 'Actions' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: /Move to/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Work' }));
    expect(picks).toEqual(['work']);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('menuPlacement', () => {
  const win = { width: 400, height: 600 };
  const menu = { width: 180, height: 200 };

  it('opens under the button, lined up with its end', () => {
    expect(
      menuPlacement({ top: 100, bottom: 128, left: 300, right: 328 }, menu, win, 'end'),
    ).toEqual({
      left: 148,
      top: 132,
      maxHeight: 320,
    });
  });

  it('opens above the button near the bottom of the window', () => {
    const place = menuPlacement({ top: 520, bottom: 548, left: 20, right: 48 }, menu, win, 'start');
    expect(place).toEqual({ left: 20, bottom: 84, maxHeight: 320 });
  });

  it('stays on screen at the edges', () => {
    const place = menuPlacement({ top: 10, bottom: 38, left: 0, right: 28 }, menu, win, 'end');
    expect(place.left).toBe(8);
    const right = menuPlacement({ top: 10, bottom: 38, left: 380, right: 400 }, menu, win, 'start');
    expect(right.left).toBe(400 - 180 - 8);
  });
});
