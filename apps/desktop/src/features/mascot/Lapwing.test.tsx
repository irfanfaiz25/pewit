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
    const svg = container.querySelector('.lapwing');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('data-mood', 'working');
    expect(svg).toHaveAttribute('data-moment', 'blink');
    expect(svg).toHaveAttribute('data-loop', 'peck');
  });

  it('draws only the pose while it holds still', () => {
    const { container } = render(
      <Lapwing mood="working" moment="blink" loop="peck" sweat={false} still />,
    );
    const svg = container.querySelector('.lapwing');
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

  it('stops every motion under Reduce Motion, the walk included', () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(
      css.slice(css.indexOf('/* The lapwing on the island')),
    )?.[1];
    expect(block).toBeDefined();
    for (const part of ['.lapwing *', '.mascot-ping', '.mascot-alert', '.mascot-dot']) {
      expect(block).toContain(part);
    }
    expect(block).toMatch(/animation: none !important;/);
    expect(block).toMatch(/\.lapwing-walker \{\s*transition: none !important;/);
  });

  it('walks: moves its walker along the pill and steps while it runs', () => {
    const { container } = render(
      <Lapwing
        mood="idle"
        moment={null}
        loop={null}
        sweat={false}
        still={false}
        at={0.5}
        span={200}
        moveMs={650}
        gait="dash"
        look="right"
      />,
    );
    const walker = container.querySelector<HTMLElement>('.lapwing-walker');
    expect(walker?.style.transform).toBe('translateX(100px)');
    expect(walker?.style.transition).toContain('650ms');
    const svg = container.querySelector('.lapwing');
    expect(svg).toHaveAttribute('data-gait', 'dash');
    expect(svg).toHaveAttribute('data-look', 'right');
    expect(css).toContain('[data-gait]');
  });

  it('does not slide while it holds still', () => {
    const { container } = render(
      <Lapwing
        mood="idle"
        moment={null}
        loop={null}
        sweat={false}
        still
        at={1}
        span={200}
        moveMs={650}
        gait="dash"
      />,
    );
    expect(container.querySelector<HTMLElement>('.lapwing-walker')?.style.transition).toBe('none');
    expect(container.querySelector('.lapwing')).not.toHaveAttribute('data-gait');
  });

  it('moves the loops on HTML layers, never on a part inside the SVG (that repaints the page every frame)', () => {
    const { container } = render(
      <Lapwing mood="working" moment={null} loop="peck" sweat={false} still={false} gait="dash" />,
    );
    // The layers the loops move are HTML elements the compositor can animate.
    for (const layer of ['.lapwing-body', '.lapwing-head']) {
      expect(container.querySelector(layer)?.tagName).toBe('SPAN');
    }
    // Every selector that starts a looping animation names one of those layers, or a foot or crumb for a short trip.
    const loops = [...css.matchAll(/\.lapwing\[data-(?:loop|gait)[^{]*\{[^}]*infinite/g)].map(
      (m) => m[0],
    );
    expect(loops.length).toBeGreaterThanOrEqual(5);
    for (const rule of loops) {
      const target = /\.lapwing-(body|head|crumb|foot-left|foot-right)\b/.exec(rule)?.[1];
      expect(target, rule).toBeDefined();
    }
    for (const rule of loops.filter((r) => /lapwing-(peck|nod|waddle)/.test(r))) {
      expect(rule).toMatch(/\.lapwing-(body|head)\b(?!-)/);
    }
  });
});
