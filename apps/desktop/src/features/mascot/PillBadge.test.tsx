import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PillBadge } from './PillBadge';

describe('PillBadge', () => {
  it("shows the starting agent's own mark, Claude's or Codex's", () => {
    const claude = render(<PillBadge badge={{ kind: 'agent', agent: 'claude' }} />);
    expect(claude.container.querySelector('svg[data-agent="claude"]')).not.toBeNull();
    const codex = render(<PillBadge badge={{ kind: 'agent', agent: 'codex' }} />);
    expect(codex.container.querySelector('svg[data-agent="codex"]')).not.toBeNull();
  });

  it('draws nothing without a badge', () => {
    expect(render(<PillBadge badge={null} />).container).toBeEmptyDOMElement();
  });
});
