import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Lapwing } from './Lapwing';
import { MOMENT_MS, type Moment } from './mood';

const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

describe('Lapwing', () => {
  it('shows the mood, the moment and the loop as data for the CSS, and hides from VoiceOver', () => {
    const { container } = render(
      <Lapwing mood="working" moment="blink" loop="peck" sweat={false} still={false} />,
    );
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('data-mood', 'working');
    expect(svg).toHaveAttribute('data-moment', 'blink');
    expect(svg).toHaveAttribute('data-loop', 'peck');
  });

  it('draws only the pose while it holds still', () => {
    const { container } = render(
      <Lapwing mood="working" moment="blink" loop="peck" sweat={false} still />,
    );
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('data-mood', 'working');
    expect(svg).not.toHaveAttribute('data-moment');
    expect(svg).not.toHaveAttribute('data-loop');
    expect(svg).toHaveAttribute('data-still', 'true');
  });

  it('shows the sweat drop when awake and the z while asleep', () => {
    const awake = render(<Lapwing mood="idle" moment={null} loop={null} sweat still />);
    expect(awake.container.querySelector('.lapwing-drop')).toHaveAttribute('opacity', '1');
    expect(awake.container.querySelector('.lapwing-z')).toHaveAttribute('opacity', '0');
    const asleep = render(<Lapwing mood="sleep" moment={null} loop={null} sweat still />);
    expect(asleep.container.querySelector('.lapwing-drop')).toHaveAttribute('opacity', '0');
    expect(asleep.container.querySelector('.lapwing-z')).not.toHaveAttribute('opacity', '0');
  });

  it('keeps each moment as long in the CSS as the code waits for it', () => {
    for (const [moment, ms] of Object.entries(MOMENT_MS) as [Moment, number][]) {
      const match = new RegExp(`--mascot-${moment}:\\s*(\\d+)ms;`).exec(tokens);
      expect(Number(match?.[1]), moment).toBe(ms);
      expect(css, moment).toContain(`[data-moment='${moment}']`);
    }
  });

  it('stops every motion under Reduce Motion', () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.lapwing \*,\s*\.lapwing \{\s*animation: none !important;/,
    );
  });
});
