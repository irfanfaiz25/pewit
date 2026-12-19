/**
 * The setup for each kind of agent (D-101). They all start Pewit's `pewit-mcp` helper with the agent's token in
 * `PEWIT_TOKEN`; only the way to say so differs. The syntax was checked against each client's documentation on
 * 2026-12-19: Claude Code (`claude mcp add [options] <name> -- <command>`, `--env` before the name, with another
 * option between them), Codex (`[mcp_servers.<name>]` with `command` and `env` in `config.toml`), and the usual
 * `mcpServers` JSON of APX, Claude Desktop and Cursor.
 */
export const CONNECT_CLIENTS = ['json', 'claudeCode', 'codex'] as const;
export type ConnectClient = (typeof CONNECT_CLIENTS)[number];

/** What stands where the token goes when it is no longer known. */
export const TOKEN_PLACEHOLDER = '<your-token>';

/** One word for a POSIX shell: as it is when it is plain, else in single quotes. */
export function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** The text to paste for a client. */
export function clientSetup(client: ConnectClient, helperPath: string, token: string): string {
  switch (client) {
    case 'json':
      return JSON.stringify(
        { mcpServers: { pewit: { command: helperPath, env: { PEWIT_TOKEN: token } } } },
        null,
        2,
      );
    case 'claudeCode':
      return `claude mcp add --transport stdio --env PEWIT_TOKEN=${shellQuote(token)} pewit -- ${shellQuote(helperPath)}`;
    case 'codex':
      // A JSON string is also a valid TOML basic string.
      return [
        '[mcp_servers.pewit]',
        `command = ${JSON.stringify(helperPath)}`,
        `env = { PEWIT_TOKEN = ${JSON.stringify(token)} }`,
      ].join('\n');
  }
}
