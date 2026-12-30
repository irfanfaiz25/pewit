import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { NotchTabs, type NotchTab } from './NotchTabs';

function setup(active: NotchTab = 'todos', extra: Partial<Parameters<typeof NotchTabs>[0]> = {}) {
  const onChange = vi.fn();
  const onArrange = vi.fn();
  const view = (tab: NotchTab) => (
    <NotchTabs active={tab} onChange={onChange} onArrange={onArrange} focusable {...extra} />
  );
  const { rerender } = render(view(active));
  return { onChange, onArrange, show: (tab: NotchTab) => rerender(view(tab)) };
}

const names = () => screen.getAllByRole('tab').map((tab) => tab.getAttribute('title'));
const more = () => screen.getByRole('button', { name: /^More/ });

describe('NotchTabs', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('has its first four tabs in the row, and the others under More', async () => {
    const { onChange } = setup('notes');
    expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument();
    expect(names()).toEqual(['Home', 'Todos', 'Notes', 'Docs']);
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.setup().click(more());
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual([
      'Check-in',
      'Findings',
      'Code',
      'Timer',
      'Prayer times',
      'Music',
    ]);
    await userEvent.setup().click(screen.getByRole('menuitemradio', { name: 'Timer' }));
    expect(onChange).toHaveBeenLastCalledWith('timer');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps the last tab opened from More in the row with its name, until another takes its place', () => {
    const { show } = setup('timer');
    expect(names()).toEqual(['Home', 'Todos', 'Notes', 'Docs', 'Timer']);
    expect(screen.getByRole('tab', { name: 'Timer' })).toHaveTextContent('Timer');
    show('todos');
    expect(names()).toHaveLength(5);
    show('code');
    expect(names()).toEqual(['Home', 'Todos', 'Notes', 'Docs', 'Code']);
  });

  it('has no More for a single tab, which stands in the row', () => {
    setup('home', { tabs: ['home', 'docs', 'todos', 'notes', 'timer'] });
    expect(names()).toEqual(['Home', 'Docs', 'Todos', 'Notes', 'Timer']);
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull();
  });

  it('leads from More to where the tabs are arranged', async () => {
    const { onArrange } = setup();
    await userEvent.setup().click(more());
    await userEvent.setup().click(screen.getByRole('menuitem', { name: 'Arrange tabs…' }));
    expect(onArrange).toHaveBeenCalledTimes(1);
  });

  it('says that something waits under More, and how much and where in it', async () => {
    const { show } = setup('home', { attention: { findings: 3 } });
    const button = screen.getByRole('button', { name: 'More, something waits for you' });
    expect(button.querySelector('.bg-clay')).not.toBeNull();
    await userEvent.setup().click(button);
    expect(screen.getByRole('menuitemradio', { name: 'Findings, 3 waiting' })).toHaveTextContent(
      '3',
    );
    await userEvent.setup().keyboard('{Escape}');
    // In the row the tab says it itself.
    show('findings');
    show('home');
    expect(screen.getByRole('button', { name: 'More' }).querySelector('.bg-clay')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Findings' }).querySelector('.bg-clay')).not.toBeNull();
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

  it('wraps from Home to the last tab in the row with Left', async () => {
    const user = userEvent.setup();
    const { onChange } = setup('home');
    screen.getByRole('tab', { name: 'Home' }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('docs');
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
    expect(onChange).toHaveBeenLastCalledWith('docs');
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenLastCalledWith('home');
  });

  it('puts only the chosen tab in the Tab order, and none while the panel is closed', () => {
    const { unmount } = render(
      <NotchTabs active="notes" onChange={() => {}} onArrange={() => {}} focusable />,
    );
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Todos' })).toHaveAttribute('tabindex', '-1');
    unmount();
    render(<NotchTabs active="notes" onChange={() => {}} onArrange={() => {}} focusable={false} />);
    expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('tabindex', '-1');
  });

  it('marks a tab that needs the person with a dot, but not the chosen one', () => {
    const { container } = render(
      <NotchTabs
        active="notes"
        onChange={() => {}}
        onArrange={() => {}}

        focusable
        attention={{ todos: 2, notes: 1 }}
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
