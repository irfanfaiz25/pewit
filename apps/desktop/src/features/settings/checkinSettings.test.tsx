import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Template } from '@/lib/ipc/data';
import { CheckinSettingsSection } from './CheckinSettingsSection';
import type { CheckinTemplates } from './useCheckinTemplates';

const template: Template = {
  id: 't1',
  name: 'Daily standup',
  days: 0b0001111,
  time: '09:00',
  spaceIds: [],
  sections: ['done', 'plan'],
  format: 'markdown',
  enabled: true,
};

function checkins(overrides: Partial<CheckinTemplates> = {}): CheckinTemplates {
  return {
    templates: [template],
    error: null,
    add: vi.fn(() => Promise.resolve(true)),
    change: vi.fn(() => Promise.resolve(true)),
    remove: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

describe('CheckinSettingsSection', () => {
  it('adds the daily standup preset (Monday to Thursday, 09:00)', async () => {
    const state = checkins({ templates: [] });
    render(<CheckinSettingsSection checkins={state} />);
    expect(screen.getByText('No check-in yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Add a daily standup/ }));
    expect(state.add).toHaveBeenCalledWith(
      expect.objectContaining({ days: 0b0001111, time: '09:00', format: 'markdown' }),
    );
  });

  it('changes days, sections and format, and keeps at least one of each', async () => {
    const state = checkins();
    render(<CheckinSettingsSection checkins={state} />);
    await userEvent.click(screen.getByRole('button', { name: 'Fri' }));
    expect(state.change).toHaveBeenLastCalledWith('t1', { days: 0b0011111 });
    await userEvent.click(screen.getByRole('button', { name: 'Mon' }));
    expect(state.change).toHaveBeenLastCalledWith('t1', { days: 0b0001110 });

    await userEvent.click(screen.getByRole('button', { name: 'Blockers' }));
    expect(state.change).toHaveBeenLastCalledWith('t1', { sections: ['done', 'plan', 'blockers'] });
    await userEvent.click(screen.getByRole('button', { name: 'Slack' }));
    expect(state.change).toHaveBeenLastCalledWith('t1', { format: 'slack' });
  });

  it('turns a template off and deletes it', async () => {
    const state = checkins();
    render(<CheckinSettingsSection checkins={state} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Turn Daily standup on or off' }));
    expect(state.change).toHaveBeenLastCalledWith('t1', { enabled: false });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Daily standup' }));
    expect(state.remove).toHaveBeenCalledWith('t1');
  });
});
