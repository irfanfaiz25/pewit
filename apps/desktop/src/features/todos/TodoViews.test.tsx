import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PanelSizeContext } from '@/features/panel/panelSize';
import '@/lib/i18n';
import { TodoViews } from './TodoViews';

const counts = { today: 2, overdue: 0, upcoming: 0, open: 5, done: 3 };

describe('TodoViews', () => {
  it('marks the current view and shows the counts that are not zero', () => {
    render(<TodoViews view="today" counts={counts} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /^Today/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All (5)' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Today (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upcoming' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done (3)' })).toBeInTheDocument();
  });

  it('reports the view that was chosen', async () => {
    const onChange = vi.fn();
    render(<TodoViews view="open" counts={counts} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Done (3)' }));
    expect(onChange).toHaveBeenCalledWith('done');
  });

  it('shows only the count of the current view in a medium panel, and still says the others', () => {
    render(
      <PanelSizeContext.Provider value="medium">
        <TodoViews view="open" counts={counts} onChange={() => {}} />
      </PanelSizeContext.Provider>,
    );
    expect(screen.getByRole('button', { name: 'All (5)' })).toHaveTextContent('All5');
    expect(screen.getByRole('button', { name: 'Done (3)' }).textContent).toBe('Done');
  });

  describe('in a narrow panel', () => {
    function narrow(onChange = vi.fn(), view: 'open' | 'today' = 'open') {
      render(
        <PanelSizeContext.Provider value="narrow">
          <TodoViews view={view} counts={counts} onChange={onChange} />
        </PanelSizeContext.Provider>,
      );
      return onChange;
    }

    it('is one menu button with the current view and its count', () => {
      narrow(vi.fn(), 'today');
      expect(screen.queryByRole('group')).toBeNull();
      const button = screen.getByRole('button', { name: 'Show' });
      expect(button).toHaveTextContent('Today (2)');
      expect(button).toHaveAttribute('aria-haspopup', 'menu');
    });

    it('lists the four views with the current one checked, and changes the view', async () => {
      const onChange = narrow();
      await userEvent.click(screen.getByRole('button', { name: 'Show' }));
      const items = screen.getAllByRole('menuitemradio');
      expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
        'true',
        'false',
        'false',
        'false',
      ]);
      expect(items.map((item) => item.textContent?.replace('✓', ''))).toEqual([
        'All (5)',
        'Today (2)',
        'Upcoming',
        'Done (3)',
      ]);
      await userEvent.click(screen.getByRole('menuitemradio', { name: 'Done (3)' }));
      expect(onChange).toHaveBeenCalledWith('done');
    });
  });
});
