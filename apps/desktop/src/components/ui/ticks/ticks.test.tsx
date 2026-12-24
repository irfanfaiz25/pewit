import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TickDial } from './TickDial';
import { TickRow } from './TickRow';

const marks = (node: Element | null) => (node?.getAttribute('d')?.match(/M/g) ?? []).length;

describe('TickDial', () => {
  const ring = { count: 60, inner: 78, outer: 97, share: 0.5, tone: 'watch' as const };

  it('is one picture with a name, and splits its ticks into lit and resting ones', () => {
    const { container } = render(
      <TickDial size={100} rings={[ring]} label="5 hours: 50% used" glow={false}>
        50%
      </TickDial>,
    );
    expect(screen.getByRole('img', { name: '5 hours: 50% used' })).toBeInTheDocument();
    const lit = container.querySelector('.tick-lit');
    expect(lit).toHaveAttribute('data-tone', 'watch');
    expect(marks(lit)).toBe(30);
    expect(marks(container.querySelector('.tick-rest'))).toBe(30);
    // A handful of nodes, whatever the number of ticks.
    expect(container.querySelectorAll('svg *').length).toBeLessThan(6);
  });

  it('is decorative without a name', () => {
    render(<TickDial size={100} rings={[ring]} />);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows the clock only when it is known', () => {
    const { rerender } = render(<TickDial size={100} rings={[{ ...ring, clock: null }]} />);
    expect(screen.queryByTestId('tick-clock')).toBeNull();
    rerender(<TickDial size={100} rings={[{ ...ring, clock: 0.4 }]} />);
    expect(screen.getByTestId('tick-clock')).toBeInTheDocument();
  });
});

describe('TickRow', () => {
  it('lights its share', () => {
    const { container } = render(<TickRow count={48} share={0.25} tone="ember" />);
    expect(container.querySelector('.tick-lit')).toHaveAttribute('data-lit', '12');
    expect(marks(container.querySelector('.tick-rest'))).toBe(36);
  });
});
