import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { NotchTabs, type NotchTab } from './NotchTabs';

function setup(active: NotchTab = 'todos', extra: Partial<Parameters<typeof NotchTabs>[0]> = {}) {
  const onChange = vi.fn();
  render(<NotchTabs active={active} onChange={onChange} focusable {...extra} />);
  return { onChange };
}

describe('NotchTabs', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('names its first four tabs and keeps the others as icons with a name', () => {
    setup('notes');
    expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument();
    const notes = screen.getByRole('tab', { name: 'Notes' });
    expect(notes).toHaveAttribute('aria-selected', 'true');
    for (const name of ['Home', 'Todos', 'Notes', 'Docs']) {
      expect(screen.getByRole('tab', { name })).toHaveTextContent(name);
    }
    const timer = screen.getByRole('tab', { name: 'Timer' });
    expect(timer).not.toHaveTextContent('Timer');
    expect(timer).toHaveAttribute('title', 'Timer');
    expect(timer).toHaveAttribute('aria-selected', 'false');
  });

  it('shows the name of an icon tab beside the icons while it is open', () => {
    const { container, rerender } = render(
      <NotchTabs active="timer" onChange={() => {}} focusable />,
    );
    const row = container.querySelector('[role="tablist"]');
    expect(row).toHaveTextContent(/Timer$/);
    rerender(<NotchTabs active="todos" onChange={() => {}} focusable />);
    expect(row).not.toHaveTextContent('Timer');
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

  it('lets the first tab take the focus when the open tab is not in the row', () => {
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
    const { unmount } = render(<NotchTabs active="notes" onChange={() => {}} focusable />);
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Todos' })).toHaveAttribute('tabindex', '-1');
    unmount();
    render(<NotchTabs active="notes" onChange={() => {}} focusable={false} />);
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '-1');
  });

  it('marks a tab that needs the person with a dot, but not the chosen one', () => {
    const { container } = render(
      <NotchTabs
        active="notes"
        onChange={() => {}}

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
    expect(screen.getByRole('tab', { name: 'Beranda' })).toBeInTheDocument();
  });
});
