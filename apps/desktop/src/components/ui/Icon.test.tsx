import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Icon } from './Icon';

const classes = (icon: React.ReactElement) =>
  render(icon).container.querySelector('svg')?.getAttribute('class')?.split(' ') ?? [];

describe('Icon', () => {
  it('always has a size, also with other classes (KI-067)', () => {
    expect(classes(<Icon name="bell" />)).toEqual(['h-4', 'w-4']);
    expect(classes(<Icon name="bell" className="text-ink-2 shrink-0" />)).toContain('h-4');
    expect(classes(<Icon name="bell" size="sm" className="shrink-0" />)).toContain('h-3.5');
  });

  it('takes the size it is given instead', () => {
    expect(classes(<Icon name="bell" className="h-6 w-6" />)).toEqual(['h-6', 'w-6']);
    expect(classes(<Icon name="bell" className="h-2/5 w-2/5" />)).not.toContain('h-4');
  });
});
