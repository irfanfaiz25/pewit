import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { DataApi, Space } from '@/lib/ipc/data';
import type { Workspace } from '@/features/todos/useWorkspace';
import { SpaceMenu } from './SpaceMenu';
import { useSpaceActions } from './useSpaceActions';
import { useSpaceHotkeys } from './useSpaceHotkeys';

const space = (id: string, name: string, patch: Partial<Space> = {}): Space => ({
  id,
  name,
  color: 'sage',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

const personal = space('a', 'Personal');
const work = space('b', 'Work');
const old = space('c', 'Old', { archived: true });

function makeApi(overrides: Partial<DataApi> = {}) {
  return {
    spacesCreate: vi.fn(() => Promise.resolve(space('n', 'Side'))),
    spacesUpdate: vi.fn(() => Promise.resolve(personal)),
    spacesMove: vi.fn(() => Promise.resolve(personal)),
    spacesSetArchived: vi.fn(() => Promise.resolve(personal)),
    ...overrides,
  } as unknown as DataApi;
}

function makeWorkspace(): Workspace {
  return {
    spaces: [personal, work],
    archivedSpaces: [old],
    activeSpace: personal,
    selectSpace: vi.fn(),
  } as unknown as Workspace;
}

async function open(api: DataApi, workspace = makeWorkspace()) {
  const user = userEvent.setup();
  render(<SpaceMenu workspace={workspace} api={api} />);
  await user.click(screen.getByRole('button', { name: /Space: Personal/ }));
  return { user, workspace };
}

describe('SpaceMenu', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('opens towards the right when its button is at the left of the panel', async () => {
    const user = userEvent.setup();
    render(<SpaceMenu workspace={makeWorkspace()} api={makeApi()} align="start" />);
    await user.click(screen.getByRole('button', { name: /Space: Personal/ }));
    const menu = screen.getByRole('group', { name: 'Spaces' });
    expect(menu).toHaveClass('left-0');
    expect(menu).not.toHaveClass('right-0');
    expect(menu.style.right).toBe('');
  });

  it('moves back inside the window when it would stick out at the left', async () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: -24, width: 260 } as DOMRect);
    await open(makeApi());
    // 24 px outside plus the 8 px margin: the right edge moves 32 px to the right.
    expect(screen.getByRole('group', { name: 'Spaces' }).style.right).toBe('-32px');
    rect.mockRestore();
  });

  it('stays where it is when it already fits', async () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 40, width: 260 } as DOMRect);
    await open(makeApi());
    expect(screen.getByRole('group', { name: 'Spaces' }).style.right).toBe('');
    rect.mockRestore();
  });

  it('switches to another Space and closes', async () => {
    const { user, workspace } = await open(makeApi());
    await user.click(screen.getByRole('button', { name: /^Work/ }));
    expect(workspace.selectSpace).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('group', { name: 'Spaces' })).toBeNull();
  });

  it('creates a Space with Enter and switches to it', async () => {
    const api = makeApi();
    const { user, workspace } = await open(api);
    await user.type(screen.getByRole('textbox', { name: 'New Space' }), 'Side{Enter}');
    expect(api.spacesCreate).toHaveBeenCalledWith({ name: 'Side' });
    await waitFor(() => expect(workspace.selectSpace).toHaveBeenCalledWith('n'));
  });

  it('shows the reason when a Space is refused', async () => {
    const api = makeApi({
      spacesCreate: vi.fn(() =>
        Promise.reject({ code: 'invalid', field: 'name', reason: 'too_long' }),
      ),
    });
    const { user } = await open(api);
    await user.type(screen.getByRole('textbox', { name: 'New Space' }), 'x{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('That name is too long.');
  });

  it('recolors, moves and archives from the editor', async () => {
    const api = makeApi();
    const { user } = await open(api);
    await user.click(screen.getByRole('button', { name: 'Edit Work' }));
    await user.click(screen.getByRole('radio', { name: 'Rose' }));
    expect(api.spacesUpdate).toHaveBeenCalledWith('b', { color: 'rose' });

    await user.click(screen.getByRole('button', { name: 'Move Work up' }));
    expect(api.spacesMove).toHaveBeenCalledWith('b', undefined);

    await user.click(screen.getByRole('button', { name: 'Archive Work' }));
    expect(api.spacesSetArchived).toHaveBeenCalledWith('b', true);
  });

  it('cannot move the first Space up or the last one down', async () => {
    const { user } = await open(makeApi());
    await user.click(screen.getByRole('button', { name: 'Edit Personal' }));
    expect(screen.getByRole('button', { name: 'Move Personal up' })).toBeDisabled();
  });

  it('restores an archived Space', async () => {
    const api = makeApi();
    const { user } = await open(api);
    await user.click(screen.getByRole('button', { name: '1 archived Space' }));
    await user.click(screen.getByRole('button', { name: 'Restore Old' }));
    expect(api.spacesSetArchived).toHaveBeenCalledWith('c', false);
  });

  it('closes with Escape and gives the focus back', async () => {
    const { user } = await open(makeApi());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Spaces' })).toBeNull();
    expect(screen.getByRole('button', { name: /Space: Personal/ })).toHaveFocus();
  });

  it('takes Escape from the panel behind it when nothing has the focus, as after a click in WebKit', async () => {
    const panel = vi.fn();
    window.addEventListener('keydown', panel);
    await open(makeApi());
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    window.removeEventListener('keydown', panel);
    expect(screen.queryByRole('group', { name: 'Spaces' })).toBeNull();
    expect(panel).not.toHaveBeenCalled();
  });
});

describe('useSpaceActions', () => {
  it('moves down after the next Space and up after the one before the target', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useSpaceActions(api));
    const list = [personal, work, space('d', 'Third')];
    await act(async () => {
      await result.current.move(personal, 1, list);
      await result.current.move(list[2] as Space, -1, list);
    });
    expect(api.spacesMove).toHaveBeenNthCalledWith(1, 'a', 'b');
    expect(api.spacesMove).toHaveBeenNthCalledWith(2, 'd', 'a');
  });

  it('does nothing at the ends of the list', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useSpaceActions(api));
    let moved = true;
    await act(async () => {
      moved = await result.current.move(personal, -1, [personal, work]);
    });
    expect(moved).toBe(false);
    expect(api.spacesMove).not.toHaveBeenCalled();
  });

  it('skips a rename that changes nothing', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useSpaceActions(api));
    await act(async () => {
      await result.current.rename(personal, 'Personal');
    });
    expect(api.spacesUpdate).not.toHaveBeenCalled();
  });
});

describe('useSpaceHotkeys', () => {
  it('switches with Cmd+number and ignores a number without a Space', () => {
    const select = vi.fn();
    renderHook(() => useSpaceHotkeys([personal, work], select));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', metaKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }));
    expect(select).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledWith('b');
  });
});
