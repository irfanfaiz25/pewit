import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import '@/lib/i18n';
import { TodoViews } from './TodoViews';

const counts = { today: 2, upcoming: 0, open: 5, done: 3 };

describe('TodoViews', () => {
  it('marks the current view and shows the counts that are not zero', () => {
    render(<TodoViews view="today" counts={counts} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /^Today/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Open$/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Today 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upcoming' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done 3' })).toBeInTheDocument();
  });

  it('reports the view that was chosen', async () => {
    const onChange = vi.fn();
    render(<TodoViews view="open" counts={counts} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Done 3' }));
    expect(onChange).toHaveBeenCalledWith('done');
  });
});
