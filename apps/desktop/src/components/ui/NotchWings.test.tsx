import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NotchWings, WING_TICKS } from './NotchWings';

const litOf = (share: number) => {
  const { container } = render(
    <NotchWings gap={220} left="left" right="right" share={share} about="limit" />,
  );
  return [...container.querySelectorAll('.tick-lit')].map((part) =>
    Number(part.getAttribute('data-lit')),
  );
};

describe('NotchWings', () => {
  it('goes on from the left wing to the right one', () => {
    expect(litOf(0)).toEqual([0, 0]);
    expect(litOf(0.39)).toEqual([9, 0]);
    expect(litOf(0.5)).toEqual([WING_TICKS, 0]);
    expect(litOf(0.8)).toEqual([WING_TICKS, 7]);
    expect(litOf(1)).toEqual([WING_TICKS, WING_TICKS]);
  });

  it('never says none or all when it is not so', () => {
    expect(litOf(0.001)).toEqual([1, 0]);
    expect(litOf(0.999)).toEqual([WING_TICKS, WING_TICKS - 1]);
  });
});
