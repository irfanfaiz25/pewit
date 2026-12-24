import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { Dock, type DockTab } from './Dock';

function setup(active: DockTab = 'todos', extra: Partial<Parameters<typeof Dock>[0]> = {}) {
  const onChange = vi.fn();
  const onAdd = vi.fn();
  render(<Dock active={active} onChange={onChange} onAdd={onAdd} focusable {...extra} />);
  return { onChange, onAdd };
}

describe('Dock', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('is a tab list; the chosen tab shows its name, the others are named icons', () => {
    setup('notes');
    expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument();
    const notes = screen.getByRole('tab', { name: 'Notes' });
    expect(notes).toHaveAttribute('aria-selected', 'true');
    expect(notes).toHaveTextContent('Notes');
    const todos = screen.getByRole('tab', { name: 'Todos' });
    expect(todos).toHaveAttribute('aria-selected', 'false');
    expect(todos).not.toHaveTextContent('Todos');
    expect(todos).toHaveAttribute('title', 'Todos');
  });

  it('shows only the tabs it is given, in that order, and arrows stay among them', async () => {
    const { onChange } = setup('docs', { tabs: ['home', 'docs', 'todos'] });
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('title'))).toEqual([
      'Home',
      'Docs',
      'Todos',
    ]);
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Docs' }));
    screen.getByRole('tab', { name: 'Docs' }).focus();
    await userEvent.setup().keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('todos');
  });

  it('lets the first tab take the focus when the open tab is not in the dock', () => {
    setup('notes', { tabs: ['home', 'todos'] });
    const [home, todos] = screen.getAllByRole('tab');
    expect(home).toHaveAttribute('tabindex', '0');
    expect(todos).toHaveAttribute('tabindex', '-1');
  });

  it('starts with Home, which labels its own panel', () => {
    setup('home');
    const home = screen.getAllByRole('tab')[0];
    expect(home).toHaveAttribute('aria-selected', 'true');
    expect(home).toHaveTextContent('Home');
    expect(home).toHaveAttribute('id', 'panel-tab-home');
    expect(home).toHaveAttribute('aria-controls', 'panel-tabpanel-home');
  });

  it('wraps from Home to the last tab with Left', async () => {
    const user = userEvent.setup();
    const { onChange } = setup('home');
    screen.getByRole('tab', { name: 'Home' }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('music');
  });

  it('keeps ids the panel below is labelled by', () => {
    setup('docs');
    expect(screen.getByRole('tab', { name: 'Docs' })).toHaveAttribute('id', 'panel-tab-docs');
    expect(screen.getByRole('tab', { name: 'Docs' })).toHaveAttribute(
      'aria-controls',
      'panel-tabpanel-docs',
    );
  });

  it('chooses a tab by click and moves between tabs with the arrow keys, Home and End', async () => {
    const user = userEvent.setup();
    const { onChange } = setup('todos');
    await user.click(screen.getByRole('tab', { name: 'Docs' }));
    expect(onChange).toHaveBeenLastCalledWith('docs');

    screen.getByRole('tab', { name: 'Todos' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('notes');
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('home');
    await user.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith('music');
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenLastCalledWith('home');
  });

  it('puts only the chosen tab in the Tab order, and none while the panel is closed', () => {
    const { unmount } = render(
      <Dock active="notes" onChange={() => {}} onAdd={() => {}} focusable />,
    );
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Todos' })).toHaveAttribute('tabindex', '-1');
    unmount();
    render(<Dock active="notes" onChange={() => {}} onAdd={() => {}} focusable={false} />);
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('button', { name: 'Add a todo' })).toHaveAttribute('tabindex', '-1');
  });

  it('adds a todo with the "+" button', async () => {
    const user = userEvent.setup();
    const { onAdd } = setup();
    await user.click(screen.getByRole('button', { name: 'Add a todo' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('marks a tab that needs the person with a dot, but not the chosen one', () => {
    const { container } = render(
      <Dock
        active="notes"
        onChange={() => {}}
        onAdd={() => {}}
        focusable
        attention={{ todos: true, notes: true }}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Todos' }).querySelector('.bg-clay')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Notes' }).querySelector('.bg-clay')).toBeNull();
    expect(container.querySelectorAll('.bg-clay').length).toBeGreaterThanOrEqual(1);
  });

  it('has names, roles and ids in English and in Indonesian', async () => {
    setup();
    expectAccessible();
    await i18n.changeLanguage('id');
    expect(screen.getByRole('button', { name: 'Tambah todo' })).toBeInTheDocument();
  });
});
