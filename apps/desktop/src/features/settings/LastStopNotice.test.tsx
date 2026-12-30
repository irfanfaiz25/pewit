import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { LastStop } from '@/lib/ipc/about';
import { expectAccessible } from '@/test/a11y';
import { LastStopNotice } from './LastStopNotice';

const REPORT = 'Pewit stopped unexpectedly\n\nPewit     1.0.0\nKind      EXC_CRASH';
async function show(stop: LastStop | null, copy = vi.fn(() => Promise.resolve(true))) {
  const view = render(<LastStopNotice api={{ lastStop: () => Promise.resolve(stop), copy }} />);
  await act(async () => {});
  return { copy, user: userEvent.setup(), ...view };
}

describe('LastStopNotice', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says nothing when every run ended by itself', async () => {
    const { container } = await show(null);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the text before it can be copied', async () => {
    const stop = { at: new Date(2026, 11, 28, 10, 52).getTime(), version: '1.0.0', report: REPORT };
    const { copy, user } = await show(stop);
    expect(screen.getByText(/stopped unexpectedly on December 28, 2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy the report' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show the report' }));
    expect(screen.getByLabelText('The report')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Copy the report' }));
    expect(copy).toHaveBeenCalledExactlyOnceWith(REPORT);
    expect(screen.getByRole('status')).toHaveTextContent('Copied');
    expectAccessible();
  });

  it('says so when it could not be copied', async () => {
    const { user } = await show(
      { at: 0, version: '1.0.0', report: REPORT },
      vi.fn(() => Promise.resolve(false)),
    );
    await user.click(screen.getByRole('button', { name: 'Show the report' }));
    await user.click(screen.getByRole('button', { name: 'Copy the report' }));
    expect(screen.getByRole('status')).toHaveTextContent(/could not be copied/);
  });

  it('has nothing to copy without a report', async () => {
    await show({ at: 0, version: '1.0.0', report: null });
    expect(screen.getByText(/closed by force/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
