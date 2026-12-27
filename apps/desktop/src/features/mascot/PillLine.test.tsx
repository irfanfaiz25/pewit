import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { PillLine } from './PillLine';

describe('PillLine', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('reads the work, a request, a finished turn and what is next', () => {
    const working = render(
      <PillLine line={{ kind: 'working', name: 'Claude', detail: 'pewit', minutes: 2 }} />,
    );
    expect(working.container).toHaveTextContent('Claude, pewit2 min');
    const asking = render(<PillLine line={{ kind: 'approval', name: 'Codex', detail: 'Bash' }} />);
    expect(asking.container).toHaveTextContent('Codex asks to go aheadBash');
    const done = render(<PillLine line={{ kind: 'done', count: 2 }} />);
    expect(done.container).toHaveTextContent('2 agents done, your turn');
    const next = render(<PillLine line={{ kind: 'next', title: 'Team call', time: '16:00' }} />);
    expect(next.container).toHaveTextContent('Team call');
    const near = render(<PillLine line={{ kind: 'prayer', prayer: 'ashar', time: '15:20' }} />);
    expect(near.container).toHaveTextContent('Asr15:20');
    expect(next.container.querySelector('.pill-line')).toHaveAttribute('aria-hidden', 'true');
  });

  it('leaves out the minutes in the first minute, and draws nothing without a line', () => {
    const fresh = render(
      <PillLine line={{ kind: 'working', name: 'Claude', detail: 'pewit', minutes: 0 }} />,
    );
    expect(fresh.container).toHaveTextContent(/^Claude, pewit$/);
    expect(render(<PillLine line={null} />).container).toBeEmptyDOMElement();
  });
});
