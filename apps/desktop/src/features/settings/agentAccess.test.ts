import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS, type AgentTool } from '@/lib/ipc/agents';
import { ADD_TOOLS, TOOL_GROUPS, levelOf, missingAddTools, toolsOf } from './agentAccess';
import { TOKEN_PLACEHOLDER, clientSetup, shellQuote } from './connectClients';

describe('access levels', () => {
  it('maps a level to its tools and back', () => {
    expect(toolsOf('read', new Set())).toEqual([]);
    expect(toolsOf('add', new Set())).toEqual([...ADD_TOOLS]);
    expect(toolsOf('custom', new Set(['note_add', 'todo_add']))).toEqual(['todo_add', 'note_add']);
    expect(levelOf([])).toBe('read');
    expect(levelOf([...ADD_TOOLS])).toBe('add');
    expect(levelOf(['todo_add'])).toBe('custom');
    expect(missingAddTools(['todo_add'])).toEqual(['note_add', 'reminder_add', 'doc_create']);
  });
});

describe('tool groups', () => {
  it('hold every tool once, in the order Settings saves them', () => {
    expect(TOOL_GROUPS.flatMap((group) => [...group.tools])).toEqual([...AGENT_TOOLS]);
  });
});

describe('client setup', () => {
  const path = '/Applications/Pewit.app/Contents/MacOS/pewit-mcp';
  it('writes the JSON, Claude Code and Codex forms', () => {
    expect(JSON.parse(clientSetup('json', path, 'tok')).mcpServers.pewit.env.PEWIT_TOKEN).toBe(
      'tok',
    );
    const code = clientSetup('claudeCode', path, 'tok');
    expect(code).toContain('claude mcp add');
    expect(code).toContain('PEWIT_TOKEN=tok');
    expect(code).toContain(`-- ${path}`);
    const codex = clientSetup('codex', path, 'tok');
    expect(codex).toContain('[mcp_servers.pewit]');
    expect(codex).toContain('PEWIT_TOKEN = "tok"');
  });
  it('quotes paths with spaces and keeps the placeholder visible', () => {
    expect(shellQuote('/a b/c')).toBe("'/a b/c'");
    expect(shellQuote("it's")).toBe("'it'\\''s'");
    expect(clientSetup('claudeCode', '/a b/pewit-mcp', TOKEN_PLACEHOLDER)).toContain(
      TOKEN_PLACEHOLDER,
    );
  });

  it('keeps every tool that changes what exists out of "Read and add", and lists them for Custom', () => {
    const edits: AgentTool[] = [
      'todo_complete',
      'todo_reopen',
      'todo_update',
      'todo_steps',
      'todo_move',
      'reminders_list',
      'reminder_update',
      'reminder_complete',
      'findings_list',
      'finding_ready',
      'finding_reply',
      'note_append',
      'note_edit',
      'doc_append',
      'doc_edit',
    ];
    for (const tool of edits) {
      expect(ADD_TOOLS).not.toContain(tool);
      expect(AGENT_TOOLS).toContain(tool);
    }
    // An agent that has an edit tool on is Custom, and the edit tools are the ones the person ticks one by one.
    expect(levelOf([...ADD_TOOLS, 'doc_edit'])).toBe('custom');
    expect(toolsOf('custom', new Set<AgentTool>(['doc_edit', 'todo_update']))).toEqual([
      'todo_update',
      'doc_edit',
    ]);
  });
});
