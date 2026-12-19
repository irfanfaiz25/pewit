import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectAccessible } from '@/test/a11y';
import i18n from '@/lib/i18n';
import type { Agent, AgentsApi } from '@/lib/ipc/agents';
import type { Space } from '@/lib/ipc/generated/Space';
import { AiAccessSection } from './AiAccessSection';
import { useAgents } from './useAgents';

const TOKEN = `pwt_${'A'.repeat(43)}`;

const space = (id: string, name: string): Space => ({
  id,
  name,
  color: 'sage',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
});

const agent = (patch: Partial<Agent> = {}): Agent => ({
  id: 'a1',
  name: 'APX',
  spaceIds: ['work'],
  createdAt: 1,
  lastUsedAt: null,
  revoked: false,
  ...patch,
});

function makeApi(initial: Agent[] = []) {
  let list = initial;
  let on = false;
  const api = {
    enabled: vi.fn(() => Promise.resolve(on)),
    helperPath: vi.fn(() => Promise.resolve('/Applications/Pewit.app/Contents/MacOS/pewit-mcp')),
    setEnabled: vi.fn((next: boolean) => {
      on = next;
      return Promise.resolve();
    }),
    list: vi.fn(() => Promise.resolve(list)),
    create: vi.fn((name: string, spaceIds: string[]) => {
      const made = agent({ id: 'new', name, spaceIds });
      list = [...list, made];
      return Promise.resolve({ agent: made, token: TOKEN });
    }),
    setSpaces: vi.fn((id: string, spaceIds: string[]) => {
      list = list.map((item) => (item.id === id ? { ...item, spaceIds } : item));
      return Promise.resolve(list.find((item) => item.id === id) ?? agent());
    }),
    revoke: vi.fn((id: string) => {
      list = list.map((item) => (item.id === id ? { ...item, revoked: true } : item));
      return Promise.resolve(agent({ id, revoked: true }));
    }),
    forget: vi.fn((id: string) => {
      list = list.filter((item) => item.id !== id);
      return Promise.resolve();
    }),
    spaces: vi.fn(() => Promise.resolve([space('work', 'Work'), space('home', 'Home')])),
    copy: vi.fn(() => Promise.resolve(true)),
  } satisfies AgentsApi;
  return api;
}

function Harness({ api }: { api: AgentsApi }) {
  return <AiAccessSection agents={useAgents(api)} />;
}

beforeEach(() => {
  void i18n.changeLanguage('en');
});

describe('Settings → AI access', () => {
  it('is off until switched on, and says plainly what an agent does with the data', async () => {
    const api = makeApi();
    const { container } = render(<Harness api={api} />);
    const toggle = await screen.findByRole('switch', { name: 'Allow AI agents' });
    await waitFor(() => expect(toggle).not.toBeDisabled());
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/never over the internet/)).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(api.setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    await expectAccessible(container);
  });

  it('makes an agent for the chosen Spaces and shows its token once, with Copy', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add agent…' }));
    const create = screen.getByRole('button', { name: 'Create token' });
    expect(create).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Name'), 'APX');
    expect(create).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    await userEvent.click(create);
    expect(api.create).toHaveBeenCalledWith('APX', ['work']);

    const shown = await screen.findByRole('region', { name: 'Token for APX' });
    expect(within(shown).getByLabelText('Token')).toHaveValue(TOKEN);
    await userEvent.click(within(shown).getByRole('button', { name: 'Copy token' }));
    expect(api.copy).toHaveBeenCalledWith(TOKEN);
    expect(await within(shown).findByText('Copied.')).toBeInTheDocument();

    // The MCP settings carry the helper's path and the token, ready to paste into the agent.
    const config = within(shown).getByLabelText('MCP settings');
    expect(JSON.parse(config.textContent ?? '')).toEqual({
      mcpServers: {
        pewit: {
          command: '/Applications/Pewit.app/Contents/MacOS/pewit-mcp',
          env: { PEWIT_TOKEN: TOKEN },
        },
      },
    });
    await userEvent.click(within(shown).getByRole('button', { name: 'Copy settings' }));
    expect(api.copy).toHaveBeenLastCalledWith(config.textContent);
    expect(await within(shown).findByText('Settings copied.')).toBeInTheDocument();

    await userEvent.click(within(shown).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('region', { name: 'Token for APX' })).toBeNull();
    expect(screen.queryByDisplayValue(TOKEN)).toBeNull();
  });

  it('lists agents with their Spaces, changes them, revokes and removes', async () => {
    const api = makeApi([agent()]);
    render(<Harness api={api} />);
    const list = await screen.findByRole('list', { name: 'Agents' });
    expect(await within(list).findByText(/Work · Not used yet/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Change the Spaces of APX' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Home' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.setSpaces).toHaveBeenCalledWith('a1', ['work', 'home']);

    await userEvent.click(screen.getByRole('button', { name: 'Revoke the token of APX' }));
    expect(api.revoke).toHaveBeenCalledWith('a1');
    expect(await screen.findByText(/Revoked: its token no longer works/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove APX from the list' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Agents' })).toBeNull());
  });

  it('shows a failure in words', async () => {
    const api = makeApi();
    api.create.mockRejectedValueOnce({ code: 'invalid', field: 'name', reason: 'too_long' });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add agent…' }));
    await userEvent.type(screen.getByLabelText('Name'), 'APX');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That name is too long.');
  });

  it('reads in Indonesian', async () => {
    await i18n.changeLanguage('id');
    render(<Harness api={makeApi()} />);
    expect(await screen.findByRole('switch', { name: 'Izinkan agen AI' })).toBeInTheDocument();
  });
});
