import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { PanelSizeContext, type PanelSize } from '@/features/panel/panelSize';
import type { DataApi } from '@/lib/ipc/data';
import { QuickAdd } from './QuickAdd';

function setup(size: PanelSize) {
  const api = {
    todosParse: vi.fn(() => Promise.resolve({ title: '', dueDate: null, dueTime: null })),
  } as unknown as DataApi;
  render(
    <PanelSizeContext.Provider value={size}>
      <QuickAdd
        api={api}
        now={{ date: '2026-12-16', time: '08:00' }}
        error={null}
        onSubmit={() => Promise.resolve(true)}
      />
    </PanelSizeContext.Provider>,
  );
}

describe('QuickAdd by panel size', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('has the full hint and the Enter key when there is room', () => {
    for (const size of ['wide', 'medium'] as const) {
      document.body.innerHTML = '';
      setup(size);
      expect(screen.getByRole('textbox', { name: 'Add a todo' })).toHaveAttribute(
        'placeholder',
        'Add a todo. Try: call vendor tomorrow 9am',
      );
      expect(document.querySelector('kbd')).not.toBeNull();
    }
  });

  it('has a short hint that is not cut off, and no key chip, when narrow', () => {
    setup('narrow');
    expect(screen.getByRole('textbox', { name: 'Add a todo' })).toHaveAttribute(
      'placeholder',
      'Add a todo',
    );
    expect(document.querySelector('kbd')).toBeNull();
  });
});
