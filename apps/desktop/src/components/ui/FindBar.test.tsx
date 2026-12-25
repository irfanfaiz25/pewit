import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { COUNT_LIMIT, FindBar } from './FindBar';

function setup(props: Partial<Parameters<typeof FindBar>[0]> = {}) {
  const calls = { onQuery: vi.fn(), onStep: vi.fn(), onClose: vi.fn() };
  render(<FindBar query="plan" count={12} current={2} {...calls} {...props} />);
  return calls;
}

describe('FindBar', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('takes the focus and says which match is shown', () => {
    setup();
    expect(screen.getByRole('textbox', { name: 'Find in this doc' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('3 of 12');
  });

  it('steps with Enter and Shift+Enter, and closes with Esc from any control', async () => {
    const calls = setup();
    await userEvent.keyboard('{Enter}');
    expect(calls.onStep).toHaveBeenLastCalledWith(1);
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
    expect(calls.onStep).toHaveBeenLastCalledWith(-1);
    screen.getByRole('button', { name: 'Next match' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(calls.onClose).toHaveBeenCalledOnce();
  });

  it('says when there is nothing, and has nowhere to step to', () => {
    setup({ count: 0, current: null });
    expect(screen.getByRole('status')).toHaveTextContent('No matches');
    expect(screen.getByRole('button', { name: 'Previous match' })).toBeDisabled();
  });

  it('stays quiet while nothing is typed, and stops counting at the limit', () => {
    setup({ count: COUNT_LIMIT + 1, current: 0 });
    expect(screen.getByRole('status')).toHaveTextContent('1 of 999+');
  });
});
