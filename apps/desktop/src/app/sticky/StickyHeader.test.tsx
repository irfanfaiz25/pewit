import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { PanelSizeContext, type PanelSize } from '@/features/panel/panelSize';
import type { Workspace } from '@/features/todos/useWorkspace';
import { StickyHeader } from './StickyHeader';

const workspace = {
  spaces: [],
  archivedSpaces: [],
  activeSpace: {
    id: 's',
    name: 'Personal',
    color: 'butter',
    position: 1,
    archived: false,
    createdAt: 0,
    updatedAt: 0,
  },
  selectSpace: vi.fn(),
} as unknown as Workspace;

function setup(size: PanelSize, pinned = false, expanded = false) {
  const handlers = {
    onTab: vi.fn(),
    onSearch: vi.fn(),
    onScan: vi.fn(),
    onTogglePin: vi.fn(),
    onCollapse: vi.fn(),
    onToggleExpanded: vi.fn(),
    onSettings: vi.fn(),
    onHide: vi.fn(),
  };
  render(
    <PanelSizeContext.Provider value={size}>
      <StickyHeader
        size={size}
        tab="todos"
        workspace={workspace}
        pinned={pinned}
        expanded={expanded}
        {...handlers}
      />
    </PanelSizeContext.Provider>,
  );
  return handlers;
}

describe('StickyHeader', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  describe('when the actions do not all fit', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    function withWidths(header: number, part: number) {
      const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get');
      const offset = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get');
      client.mockImplementation(function (this: HTMLElement) {
        return this.tagName === 'HEADER' ? header : 0;
      });
      offset.mockReturnValue(part);
    }

    it('keeps search, pin and scan in the row and folds the rest, expand first', async () => {
      // Room for 4 slots: three actions and the more button.
      withWidths(100 + 100 + 104 + 4 * 32 + 10, 100);
      setup('wide');
      expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Keep on top of other windows' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Read text or QR from the screen' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      expect(
        within(screen.getByRole('menu', { name: 'More actions' }))
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual([
        'Open Settings',
        'Collapse to the title row (⌘⇧M)',
        'Expand to the screen height (⌘⇧F)',
      ]);
      expect(screen.getByRole('button', { name: 'Hide (Esc)' })).toBeInTheDocument();
    });
  });

  describe('wide', () => {
    it('shows the tabs side by side and every action', () => {
      setup('wide');
      expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument();
      expect(screen.getAllByRole('tab')).toHaveLength(5);
      for (const name of [
        'Search',
        'Read text or QR from the screen',
        'Keep on top of other windows',
        'Open Settings',
        'Hide (Esc)',
      ]) {
        expect(screen.getByRole('button', { name })).toBeInTheDocument();
      }
      expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    });
  });

  describe('medium', () => {
    it('folds the tabs into one menu and keeps every action in the row', async () => {
      const { onTab } = setup('medium');
      expect(screen.queryByRole('tablist')).toBeNull();
      const tabs = screen.getByRole('button', { name: 'Sections' });
      expect(tabs).toHaveTextContent('Todos');
      expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Hide (Esc)' })).toBeInTheDocument();

      await userEvent.click(tabs);
      const items = screen.getAllByRole('menuitemradio');
      expect(items.map((item) => item.textContent)).toEqual([
        'Todos✓',
        'Notes',
        'Docs',
        'Check-in',
        'Findings',
      ]);
      await userEvent.click(screen.getByRole('menuitemradio', { name: 'Notes' }));
      expect(onTab).toHaveBeenCalledWith('notes');
    });
  });

  describe('narrow', () => {
    it('moves search, scan and pin into a more menu, and keeps the close button', async () => {
      const { onSearch, onScan, onTogglePin, onSettings, onHide } = setup('narrow');
      expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Keep on top of other windows' })).toBeNull();

      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      const menu = screen.getByRole('menu', { name: 'More actions' });
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual([
        'Search',
        'Keep on top of other windows',
        'Read text or QR from the screen',
        'Open Settings',
        'Collapse to the title row (⌘⇧M)',
        'Expand to the screen height (⌘⇧F)',
      ]);
      await userEvent.click(within(menu).getByRole('menuitem', { name: 'Search' }));
      expect(onSearch).toHaveBeenCalledOnce();

      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      await userEvent.click(
        screen.getByRole('menuitem', { name: 'Read text or QR from the screen' }),
      );
      expect(onScan).toHaveBeenCalledOnce();
      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Keep on top of other windows' }));
      expect(onTogglePin).toHaveBeenCalledOnce();
      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Open Settings' }));
      expect(onSettings).toHaveBeenCalledOnce();

      await userEvent.click(screen.getByRole('button', { name: 'Hide (Esc)' }));
      expect(onHide).toHaveBeenCalledOnce();
    });

    it('says whether the pin is on in the menu', async () => {
      setup('narrow', true);
      await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
      expect(
        screen.getByRole('menuitem', { name: 'Let other windows cover it' }),
      ).toBeInTheDocument();
    });

    it('still has the tabs as a menu and the Space', () => {
      setup('narrow');
      expect(screen.getByRole('button', { name: 'Sections' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Space: Personal/ })).toBeInTheDocument();
    });
  });

  it('never folds the close button away, whatever the size', () => {
    for (const size of ['wide', 'medium', 'narrow'] as const) {
      document.body.innerHTML = '';
      setup(size);
      expect(screen.getByRole('button', { name: 'Hide (Esc)' })).toBeInTheDocument();
    }
  });

  it('collapses and expands from its buttons, and says when it is expanded', async () => {
    const user = userEvent.setup();
    const handlers = setup('wide');
    await user.click(screen.getByRole('button', { name: 'Collapse to the title row (⌘⇧M)' }));
    expect(handlers.onCollapse).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Expand to the screen height (⌘⇧F)' }));
    expect(handlers.onToggleExpanded).toHaveBeenCalledOnce();

    document.body.innerHTML = '';
    setup('wide', false, true);
    expect(screen.getByRole('button', { name: 'Restore the size (⌘⇧F)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('folds on a double-click of its empty strip, not of a control', async () => {
    const user = userEvent.setup();
    const handlers = setup('wide');
    await user.dblClick(screen.getByRole('button', { name: 'Open Settings' }));
    expect(handlers.onCollapse).not.toHaveBeenCalled();
    const strip = document.querySelector('header [data-tauri-drag-region]') as HTMLElement;
    await user.dblClick(strip);
    expect(handlers.onCollapse).toHaveBeenCalledOnce();
  });

  it('keeps a strip to drag the window by', () => {
    const { container } = render(
      <StickyHeader
        size="narrow"
        tab="todos"
        workspace={workspace}
        pinned={false}
        expanded={false}
        onTab={() => {}}
        onSearch={() => {}}
        onScan={() => {}}
        onTogglePin={() => {}}
        onCollapse={() => {}}
        onToggleExpanded={() => {}}
        onSettings={() => {}}
        onHide={() => {}}
      />,
    );
    expect(container.querySelectorAll('[data-tauri-drag-region]').length).toBeGreaterThanOrEqual(2);
  });
});
