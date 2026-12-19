import { describe, expect, it } from 'vitest';
import { ADD_TOOLS, levelOf, missingAddTools, toolsOf } from './agentAccess';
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
});
