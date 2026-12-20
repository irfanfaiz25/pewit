import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { PillAmbience } from './PillAmbience';
import { PillLine } from './PillLine';

const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

describe('PillAmbience', () => {
  it('draws nothing at rest, so a resting pill runs no animation', () => {
    const { container } = render(<PillAmbience ambience={null} night={false} still={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('drifts three clouds while an agent works, blue at night, and holds them still when asked', () => {
    const work = render(<PillAmbience ambience="work" night still={false} />);
    const field = work.container.querySelector('.pill-ambience');
    expect(field).toHaveAttribute('aria-hidden', 'true');
    expect(field).toHaveAttribute('data-tone', 'work');
    expect(field).toHaveAttribute('data-night', 'true');
    expect(work.container.querySelectorAll('.pill-ambience-cloud')).toHaveLength(3);
    const attention = render(<PillAmbience ambience="attention" night still />);
    const warm = attention.container.querySelector('.pill-ambience');
    expect(warm).not.toHaveAttribute('data-night');
    expect(warm).toHaveAttribute('data-still', 'true');
  });

  it('sweeps one sheen when the work is done', () => {
    const { container } = render(<PillAmbience ambience="done" night={false} still={false} />);
    expect(container.querySelector('.pill-ambience-sheen')).not.toBeNull();
    expect(container.querySelector('.pill-ambience-cloud')).toBeNull();
    expect(css).toMatch(/pill-sheen var\(--mascot-sheen-sweep\) var\(--ease-standard\) 1 forwards/);
  });

  it('stops under Reduce Motion', () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(
      css.slice(css.indexOf("/* The pill's moving background")),
    )?.[1];
    expect(block).toContain('.pill-ambience-cloud');
    expect(block).toContain('.pill-ambience-sheen');
  });
});

describe('PillLine', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('reads the work, a request, a finished turn and what is next', () => {
    const working = render(
      <PillLine line={{ kind: 'working', name: 'Claude', detail: 'pewit', minutes: 2 }} />,
    );
    expect(working.container).toHaveTextContent('Claude · pewit2 min');
    const asking = render(<PillLine line={{ kind: 'approval', name: 'Codex', detail: 'Bash' }} />);
    expect(asking.container).toHaveTextContent('Codex asks to go aheadBash');
    const done = render(<PillLine line={{ kind: 'done', count: 2 }} />);
    expect(done.container).toHaveTextContent('2 agents done · your turn');
    const next = render(<PillLine line={{ kind: 'next', title: 'Team call', time: '16:00' }} />);
    expect(next.container).toHaveTextContent('Team call');
    expect(next.container.querySelector('.pill-line')).toHaveAttribute('aria-hidden', 'true');
  });

  it('leaves out the minutes in the first minute, and draws nothing without a line', () => {
    const fresh = render(
      <PillLine line={{ kind: 'working', name: 'Claude', detail: 'pewit', minutes: 0 }} />,
    );
    expect(fresh.container).toHaveTextContent(/^Claude · pewit$/);
    expect(render(<PillLine line={null} />).container).toBeEmptyDOMElement();
  });
});
