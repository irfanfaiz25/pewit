import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { agentKind } from './pillWords';
import { AgentLogo } from './AgentLogo';

describe('AgentLogo', () => {
  it('knows which tool a row is: Codex, or Claude (an APX profile runs Claude Code too)', () => {
    expect(agentKind('codex')).toBe('codex');
    expect(agentKind('claude')).toBe('claude');
    expect(agentKind(null)).toBe('claude');
    expect(agentKind('AIF (pro)')).toBe('claude');
  });

  it('draws each tool its own mark, hidden from VoiceOver', () => {
    const claude = render(<AgentLogo agent="claude" />).container.querySelector('svg');
    const codex = render(<AgentLogo agent="codex" size={20} />).container.querySelector('svg');
    expect(claude).toHaveAttribute('aria-hidden', 'true');
    expect(claude).toHaveAttribute('data-agent', 'claude');
    expect(claude).toHaveAttribute('fill', 'var(--accent-fill)');
    expect(codex).toHaveAttribute('data-agent', 'codex');
    expect(codex).toHaveAttribute('width', '20');
    expect(codex).toHaveAttribute('fill', 'currentColor');
    // Two different drawings.
    expect(claude?.querySelector('path')?.getAttribute('d')).not.toBe(
      codex?.querySelector('path')?.getAttribute('d'),
    );
  });
});
