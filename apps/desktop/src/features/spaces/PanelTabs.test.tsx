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
    expect(tab('Docs')).toBeEnabled();
    expect(tab('Docs')).toHaveAttribute('aria-controls', tabPanelId('docs'));
  });

  it('only the selected tab is in the Tab order', () => {
    render(<Harness />);
    expect(tab('Todos')).toHaveAttribute('tabindex', '0');
    expect(tab('Notes')).toHaveAttribute('tabindex', '-1');
  });

  it('arrow keys move between the tabs, select them and keep focus', async () => {
    render(<Harness />);
    tab('Todos').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Notes')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Notes')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Docs')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Check-in')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Findings')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Todos')).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(tab('Findings')).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(tab('Todos')).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(tab('Findings')).toHaveFocus();
  });

  it('leaves out a tab it is not given, also for the arrow keys', async () => {
    render(
      <PanelTabs
        tabs={['todos', 'notes']}
        active="todos"
        onChange={() => {}}
        inactiveClass="text-ink-2"
      />,
    );
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    tab('Todos').focus();
    await userEvent.keyboard('{End}');
    expect(tab('Notes')).toHaveFocus();
  });

  describe('compact', () => {
    function Compact({ start = 'todos' as PanelTab }) {
      const [tab, setTab] = useState<PanelTab>(start);
      return (
        <>
          <PanelTabs active={tab} onChange={setTab} inactiveClass="text-ink-2" compact />
          <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
            panel
          </div>
        </>
      );
    }

    it('is one button with the current tab that opens a menu of them all', async () => {
      render(<Compact />);
      expect(screen.queryByRole('tablist')).toBeNull();
      const button = screen.getByRole('button', { name: 'Sections' });
      expect(button).toHaveTextContent('Todos');
      await userEvent.click(button);
      expect(
        screen.getAllByRole('menuitemradio').map((item) => item.getAttribute('aria-checked')),
      ).toEqual(['true', 'false', 'false', 'false', 'false']);
    });

    it('switches the tab from the menu, and the button follows', async () => {
      render(<Compact />);
      await userEvent.click(screen.getByRole('button', { name: 'Sections' }));
      await userEvent.click(screen.getByRole('menuitemradio', { name: 'Docs' }));
      expect(screen.getByRole('button', { name: 'Sections' })).toHaveTextContent('Docs');
    });

    it('keeps the panel named by the button, as it is by a selected tab', () => {
      render(<Compact start="notes" />);
      const labelled = screen.getByRole('tabpanel').getAttribute('aria-labelledby');
      expect(labelled).toBe(tabId('notes'));
      expect(document.getElementById(labelled ?? '')).toBe(
        screen.getByRole('button', { name: 'Sections' }),
      );
    });
  });

  it('with icons, only the selected tab shows its name and every tab keeps its accessible name', () => {
    render(<PanelTabs active="notes" onChange={() => {}} inactiveClass="text-ink-2" icons />);
    expect(tab('Notes')).toHaveTextContent('Notes');
    expect(tab('Todos')).toHaveTextContent('');
    expect(tab('Check-in')).toHaveAttribute('title', 'Check-in');
    expect(tab('Docs')).toBeEnabled();
  });
});
