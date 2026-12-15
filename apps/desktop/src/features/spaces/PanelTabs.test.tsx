import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { PanelTabs, tabId, tabPanelId, type PanelTab } from './PanelTabs';

function Harness({ start = 'todos' as PanelTab }) {
  const [tab, setTab] = useState<PanelTab>(start);
  return <PanelTabs active={tab} onChange={setTab} inactiveClass="text-ink-2" />;
}

const tab = (name: string) => screen.getByRole('tab', { name });

describe('PanelTabs', () => {
  it('is a named tablist whose tabs point at their panels', () => {
    void i18n.changeLanguage('en');
    render(<Harness />);
    expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument();
    expect(tab('Todos')).toHaveAttribute('id', tabId('todos'));
    expect(tab('Todos')).toHaveAttribute('aria-controls', tabPanelId('todos'));
    expect(tab('Docs')).toBeDisabled();
    expect(tab('Docs')).not.toHaveAttribute('aria-controls');
  });

  it('only the selected tab is in the Tab order', () => {
    render(<Harness />);
    expect(tab('Todos')).toHaveAttribute('tabindex', '0');
    expect(tab('Notes')).toHaveAttribute('tabindex', '-1');
  });

  it('arrow keys move between the available tabs, select them and keep focus', async () => {
    render(<Harness />);
    tab('Todos').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Notes')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Notes')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Todos')).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(tab('Notes')).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(tab('Todos')).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(tab('Notes')).toHaveFocus();
  });

  it('never lands on the Docs tab', async () => {
    render(<Harness start="notes" />);
    tab('Notes').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Docs')).toHaveAttribute('aria-selected', 'false');
  });
});
