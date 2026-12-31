import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectAccessible } from '@/test/a11y';
import i18n from '@/lib/i18n';
import type { Agent, AgentActivity, AgentsApi, AgentTool, Approval } from '@/lib/ipc/agents';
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
  tools: [],
  createdAt: 1,
  lastUsedAt: null,
  revoked: false,
  ...patch,
});

const entry = (patch: Partial<AgentActivity> = {}): AgentActivity => ({
  id: 'e1',
  agentId: 'a1',
  agentName: 'APX',
  tool: 'todo_add',
  itemKind: 'todo',
  itemId: 't1',
  summary: 'Call the vendor',
  createdAt: Date.UTC(2026, 11, 16, 10),
  undoneAt: null,
  sent: false,
  ...patch,
});

const asking = (patch: Partial<Approval> = {}): Approval => ({
  id: 'r1',
  agentId: 'a1',
  agentName: 'APX',
  kind: 'doc',
  itemId: 'd1',
  title: 'Plan',
  todos: [],
  bytes: 2048,
  days: 7,
  requestedAt: Date.now(),
  expiresAt: Date.now() + 120_000,
  state: { state: 'waiting' },
  ...patch,
});

function makeApi(
  initial: Agent[] = [],
  log: AgentActivity[] = [],
  asked: Approval[] = [],
  startOn = true,
  news = false,
) {
  let list = initial;
  let activity = log;
  let waiting = asked;
  let on = startOn;
  let changed: (() => void) | null = null;
  const api = {
    enabled: vi.fn(() => Promise.resolve(on)),
    helperPath: vi.fn(() => Promise.resolve('/Applications/Pewit.app/Contents/MacOS/pewit-mcp')),
    setEnabled: vi.fn((next: boolean) => {
      on = next;
      return Promise.resolve();
    }),
    news: vi.fn(() => Promise.resolve(news)),
    newsSeen: vi.fn(() => {
      news = false;
      return Promise.resolve();
    }),
    list: vi.fn(() => Promise.resolve(list)),
    create: vi.fn((name: string, spaceIds: string[], tools: AgentTool[]) => {
      const made = agent({ id: 'new', name, spaceIds, tools });
      list = [...list, made];
      return Promise.resolve({ agent: made, token: TOKEN });
    }),
    rotate: vi.fn((id: string) => {
      const old = list.find((item) => item.id === id) ?? agent();
      const made = { ...old, id: 'rotated', lastUsedAt: null };
      list = [...list.map((item) => (item.id === id ? { ...item, revoked: true } : item)), made];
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
    setTools: vi.fn((id: string, tools: AgentTool[]) => {
      list = list.map((item) => (item.id === id ? { ...item, tools } : item));
      return Promise.resolve(list.find((item) => item.id === id) ?? agent());
    }),
    activity: vi.fn(() => Promise.resolve(activity)),
    undo: vi.fn((id: string) => {
      activity = activity.map((item) => (item.id === id ? { ...item, undoneAt: 5 } : item));
      return Promise.resolve(activity.find((item) => item.id === id) ?? entry());
    }),
    approvals: vi.fn(() => Promise.resolve(waiting)),
    approve: vi.fn((id: string) => {
      const found = waiting.find((item) => item.id === id) ?? asking();
      waiting = waiting.filter((item) => item.id !== id);
      return Promise.resolve(found);
    }),
    deny: vi.fn((id: string) => {
      waiting = waiting.filter((item) => item.id !== id);
      return Promise.resolve();
    }),
    onChanged: vi.fn((callback: () => void) => {
      changed = callback;
      return Promise.resolve(() => {
        changed = null;
      });
    }),
    spaces: vi.fn(() => Promise.resolve([space('work', 'Work'), space('home', 'Home')])),
    copy: vi.fn(() => Promise.resolve(true)),
  } satisfies AgentsApi;
  /** An agent changed something while Settings is open. */
  const agentChanged = (next: AgentActivity[]) => {
    activity = next;
    changed?.();
  };
  return Object.assign(api, { agentChanged });
}

function Harness({ api }: { api: AgentsApi }) {
  return <AiAccessSection agents={useAgents(api)} />;
}

beforeEach(() => {
  void i18n.changeLanguage('en');
});

describe('Settings → AI access', () => {
  it('is off until switched on, and says plainly what an agent does with the data', async () => {
    const api = makeApi([], [], [], false);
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
    expect(api.create).toHaveBeenCalledWith('APX', ['work'], []);

    const shown = await screen.findByRole('region', { name: 'Token for APX' });
    expect(within(shown).getByLabelText('Token')).toHaveValue(TOKEN);
    await userEvent.click(within(shown).getByRole('button', { name: 'Copy token' }));
    expect(api.copy).toHaveBeenCalledWith(TOKEN);
    expect(await within(shown).findByText('Copied.')).toBeInTheDocument();

    // The setup carries the helper's path and the token, ready to paste into the agent.
    const config = within(shown).getByLabelText('MCP settings');
    expect(JSON.parse(config.textContent ?? '')).toEqual({
      mcpServers: {
        pewit: {
          command: '/Applications/Pewit.app/Contents/MacOS/pewit-mcp',
          env: { PEWIT_TOKEN: TOKEN },
        },
      },
    });
    await userEvent.click(within(shown).getByRole('button', { name: 'Copy setup' }));
    expect(api.copy).toHaveBeenLastCalledWith(config.textContent);
    expect(await within(shown).findByText('Setup copied.')).toBeInTheDocument();
    expect(within(shown).getByText('Waiting for the first call…')).toBeInTheDocument();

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

  it('lets an agent change only the tools turned on for it', async () => {
    const api = makeApi([agent()]);
    render(<Harness api={api} />);
    expect(await screen.findByText('Reads only')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Choose what APX may change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Custom' }));
    // Custom starts from the add tools; untick two to keep the rest.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Add reminders' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Create docs' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    // Saved in the fixed order, whatever order they were ticked in.
    expect(api.setTools).toHaveBeenCalledWith('a1', ['todo_add', 'note_add']);
    expect(await screen.findByText('Can also: Add todos, Add notes')).toBeInTheDocument();
  });

  it('groups the switches, says what each group reads, and has the new ones off', async () => {
    const api = makeApi([agent({ tools: ['todo_add', 'todo_update'] })]);
    const { container } = render(<Harness api={api} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Choose what APX may change' }),
    );
    // The choice of a level is a group too, without a legend.
    const legends = screen
      .getAllByRole('group')
      .flatMap((group) => [...group.querySelectorAll(':scope > legend')]);
    expect(legends.map((legend) => legend.textContent)).toEqual([
      'Todos',
      'Notes',
      'Docs',
      'Reminders',
      'Findings',
      'Links',
    ]);
    const todos = screen.getByRole('group', { name: 'Todos' });
    expect(within(todos).getByText(/note, steps and reminder/)).toBeInTheDocument();
    expect(within(todos).getByRole('checkbox', { name: /Move todos/ })).not.toBeChecked();
    const reminders = screen.getByRole('group', { name: 'Reminders' });
    const read = within(reminders).getByRole('checkbox', { name: /Read reminders/ });
    expect(read).not.toBeChecked();
    // What cannot be undone is said beside its switch, before it is on.
    const answer = screen.getByRole('checkbox', { name: 'Answer developers on a finding' });
    expect(answer).not.toBeChecked();
    expect(answer).toHaveAccessibleDescription(/Sent is sent/);
    await expectAccessible(container);
    await userEvent.click(read);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.setTools).toHaveBeenCalledWith('a1', ['todo_add', 'todo_update', 'reminders_list']);
  });

  it('says once after the update that agents read more', async () => {
    const api = makeApi([agent()], [], [], true, true);
    const { container } = render(<Harness api={api} />);
    const news = await screen.findByRole('region', { name: 'Your agents can read more now' });
    expect(within(news).getByText(/make the note private/)).toBeInTheDocument();
    await expectAccessible(container);
    await userEvent.click(within(news).getByRole('button', { name: 'Got it' }));
    expect(api.newsSeen).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Your agents can read more now' })).toBeNull(),
    );
  });

  it('does not say so to someone whose agents are all revoked', async () => {
    render(<Harness api={makeApi([agent({ revoked: true })], [], [], true, true)} />);
    expect(await screen.findByText(/Revoked/)).toBeInTheDocument();
    expect(screen.queryByText('Your agents can read more now')).toBeNull();
  });

  it('says what an agent cannot do yet, with a link to the access level', async () => {
    const api = makeApi([agent({ tools: ['todo_add'] })]);
    render(<Harness api={api} />);
    expect(await screen.findByText(/Cannot add notes, reminders, docs yet\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change what APX may do' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Add todos' })).toBeChecked();
  });

  it('says nothing about what it cannot do once an agent can add everything', async () => {
    const api = makeApi([agent({ tools: ['todo_add', 'note_add', 'reminder_add', 'doc_create'] })]);
    render(<Harness api={api} />);
    expect(await screen.findByText(/Can also:/)).toBeInTheDocument();
    expect(screen.queryByText(/Cannot add/)).toBeNull();
  });

  it('does not list what a revoked agent cannot do', async () => {
    const api = makeApi([agent({ revoked: true })]);
    render(<Harness api={api} />);
    expect(await screen.findByText(/Revoked/)).toBeInTheDocument();
    expect(screen.queryByText(/Cannot add/)).toBeNull();
  });

  it('makes an agent that can already add, with a preset', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add agent…' }));
    await userEvent.type(screen.getByLabelText('Name'), 'APX');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    await userEvent.click(screen.getByRole('button', { name: 'Read and add' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));
    expect(api.create).toHaveBeenCalledWith(
      'APX',
      ['work'],
      ['todo_add', 'note_add', 'reminder_add', 'doc_create'],
    );
  });

  it('will not make an agent while Allow AI agents is off', async () => {
    const api = makeApi([], [], [], false);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add agent…' }));
    await userEvent.type(screen.getByLabelText('Name'), 'APX');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    expect(screen.getByRole('button', { name: 'Create token' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(api.setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create token' })).toBeEnabled());
  });

  it('shows the setup again with a placeholder, and makes a new token only after a confirm', async () => {
    const api = makeApi([agent()]);
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Show setup for APX' }));
    const panel = screen.getByRole('region', { name: 'Setup for APX' });
    expect(within(panel).getByLabelText('MCP settings').textContent).toContain('<your-token>');
    expect(within(panel).queryByLabelText('Token')).toBeNull();
    await userEvent.click(within(panel).getByRole('button', { name: 'Make a new token' }));
    expect(api.rotate).not.toHaveBeenCalled();
    await userEvent.click(within(panel).getByRole('button', { name: 'Make new token' }));
    expect(api.rotate).toHaveBeenCalledWith('a1');
    const fresh = await screen.findByRole('region', { name: 'Token for APX' });
    expect(within(fresh).getByLabelText('Token')).toHaveValue(TOKEN);
  });

  it('turns "waiting" into "connected" when the agent first calls', async () => {
    const api = makeApi();
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add agent…' }));
    await userEvent.type(screen.getByLabelText('Name'), 'APX');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));
    expect(await screen.findByText('Waiting for the first call…')).toBeInTheDocument();
    // The server announces the first call; the list then carries lastUsedAt.
    const list = (await api.list()) as Agent[];
    api.list.mockResolvedValue(list.map((item) => ({ ...item, lastUsedAt: 5 })));
    act(() => api.agentChanged([]));
    expect(await screen.findByText(/Connected\. The agent has called Pewit/)).toBeInTheDocument();
  });

  it('lists what agents changed, with Undo, and refreshes when an agent changes something', async () => {
    const api = makeApi([agent()]);
    const { container } = render(<Harness api={api} />);
    expect(await screen.findByText('No changes by agents yet.')).toBeInTheDocument();

    act(() => api.agentChanged([entry()]));
    const log = await screen.findByRole('list', { name: 'Agent activity' });
    expect(within(log).getByText('APX added a todo: Call the vendor')).toBeInTheDocument();
    await expectAccessible(container);

    await userEvent.click(
      within(log).getByRole('button', { name: 'Undo: APX added a todo “Call the vendor”' }),
    );
    expect(api.undo).toHaveBeenCalledWith('e1');
    expect(await within(log).findByText('Undone')).toBeInTheDocument();
    expect(within(log).queryByRole('button', { name: /Undo/ })).toBeNull();
  });

  it('asks about a link with Deny first and focused, and approves only on a click', async () => {
    const api = makeApi([agent()], [], [asking()]);
    const { container } = render(<Harness api={api} />);
    const card = await screen.findByRole('listitem', { name: 'APX asks to share “Plan”' });
    expect(within(card).getByText(/Doc · 2 kB · for 7 days/)).toBeInTheDocument();
    expect(within(card).getByText(/No answer by .* means no/)).toBeInTheDocument();
    const deny = within(card).getByRole('button', { name: 'Deny' });
    await waitFor(() => expect(deny).toHaveFocus());
    // Deny comes before Share, so the first press of Enter says no.
    const buttons = within(card).getAllByRole('button');
    expect(buttons[0]).toBe(deny);
    await expectAccessible(container);

    await userEvent.click(within(card).getByRole('button', { name: 'Share for 7 days' }));
    expect(api.approve).toHaveBeenCalledWith('r1');
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'APX asks to share “Plan”' })).toBeNull(),
    );
  });

  it('shows the todos of a list before it is shared', async () => {
    const todos = Array.from({ length: 10 }, (_, at) => `Todo ${String(at + 1)}`);
    const api = makeApi([agent()], [], [asking({ kind: 'todos', title: 'Work', todos })]);
    const { container } = render(<Harness api={api} />);
    const card = await screen.findByRole('listitem', {
      name: 'APX asks to share a list of 10 todos from “Work”',
    });
    const list = within(card).getByRole('list', { name: 'Todos that would be shared' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    await waitFor(() => expect(within(card).getByRole('button', { name: 'Deny' })).toHaveFocus());
    await userEvent.click(within(card).getByRole('button', { name: 'Show all 10' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(list).toHaveFocus();
    expect(within(card).getByText(/dates and stars too/)).toBeInTheDocument();
    await expectAccessible(container);
  });

  it('has no Undo for an answer that was sent, and says so when it left just then', async () => {
    const reply = {
      tool: 'finding_reply',
      itemKind: 'finding',
      summary: 'Total is wrong',
    } as const;
    const api = makeApi(
      [agent()],
      [entry({ ...reply, id: 'e2' }), entry({ ...reply, sent: true })],
    );
    api.undo.mockRejectedValueOnce({ code: 'invalid', field: 'body', reason: 'sent' });
    render(<Harness api={api} />);
    expect(await screen.findByText('Sent')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Undo:/ }));
    expect(api.undo).toHaveBeenCalledWith('e2');
    expect(await screen.findByRole('alert')).toHaveTextContent(/left this Mac already/);
  });

  it('says that Undo would take back too much', async () => {
    const api = makeApi([agent()], [entry()]);
    api.undo.mockRejectedValueOnce({ code: 'conflict', entity: 'agent' });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: /^Undo:/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed after the agent did this/);
  });

  it('says no with Enter on the focused Deny', async () => {
    const api = makeApi([agent()], [], [asking()]);
    render(<Harness api={api} />);
    const deny = await screen.findByRole('button', { name: 'Deny' });
    await waitFor(() => expect(deny).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    expect(api.deny).toHaveBeenCalledWith('r1');
    expect(api.approve).not.toHaveBeenCalled();
  });

  it('explains a request that is no longer waiting', async () => {
    const api = makeApi([agent()], [], [asking()]);
    api.approve.mockRejectedValueOnce({ code: 'conflict', entity: 'share' });
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Share for 7 days' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer waiting/);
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
