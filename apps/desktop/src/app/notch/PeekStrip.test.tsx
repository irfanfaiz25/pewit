import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/lib/i18n';
import { aTrack } from '@/test/music';
import { PeekStrip } from './PeekStrip';

type Props = ComponentProps<typeof PeekStrip>;

const strip = (part: Partial<Props> = {}) =>
  render(
    <PeekStrip
      shown
      reducedMotion
      gap={220}
      middleSeen={false}
      mood="idle"
      bird
      urgent={0}
      ticks={{ about: 'day', count: 96, share: 0.5, tone: 'paper' }}
      fiveHour={null}
      worker={null}
      dueToday={3}
      nextTime="15:30"
      prayer={null}
      track={null}
      art={null}
      {...part}
    />,
  );
const rows = (container: HTMLElement) => container.querySelectorAll('.ticks-row');
const working: Partial<Props> = {
  mood: 'working',
  ticks: { about: 'limit', count: 60, share: 0.39, tone: 'ok' },
  fiveHour: 39,
  worker: { agent: 'AIF Claude' },
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

it('names a prayer that is near, over the work of an agent', () => {
  const prayer = { prayer: 'maghrib', at: 0, time: '18:14', minutes: 8 } as const;
  for (const middleSeen of [true, false]) {
    const { container, unmount } = strip({ ...working, middleSeen, prayer });
    expect(container).toHaveTextContent('Maghrib8 min');
    expect(container).not.toHaveTextContent('39%');
    unmount();
  }
});

describe('PeekStrip around a real notch (D-149)', () => {
  it('has the ticks in two halves, with the day in words', () => {
    const { container } = strip();
    expect(rows(container)).toHaveLength(2);
    expect(screen.getByText('3 due')).toBeInTheDocument();
    expect(container.querySelector('.lapwing')).not.toBeNull();
  });

  it('shows the mark of the agent instead of a name that does not fit', () => {
    const { container } = strip(working);
    expect(container.querySelector('[data-agent="claude"]')).not.toBeNull();
    expect(screen.getByText('5 hr')).toBeInTheDocument();
    expect(screen.getByText('39%')).toBeInTheDocument();
    expect(screen.queryByText('AIF Claude')).toBeNull();
  });

  it('says what an agent waits for, and how many things need the person', () => {
    const ticks: Props['ticks'] = { about: 'needsYou', count: 96, share: 1, tone: 'ember' };
    const { rerender } = strip({ mood: 'approval', urgent: 2, ticks });
    expect(screen.getByText('Allow?')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    rerender(<></>);
    strip({ mood: 'needsYou', urgent: 1, ticks });
    expect(screen.getByText('Check')).toBeInTheDocument();
  });

  it('leaves the bird out when it is off', () => {
    const { container } = strip({ bird: false });
    expect(container.querySelector('.lapwing')).toBeNull();
  });

  it('shows the album and the time of a song', () => {
    const { container } = strip({ track: aTrack({ playing: false }) });
    expect(rows(container)).toHaveLength(2);
    expect(screen.getByTestId('album-none')).toBeInTheDocument();
    expect(screen.queryByText('Evening Porch')).toBeNull();
  });
});

describe('PeekStrip where the middle can be seen', () => {
  it('stays one line of ticks with the name of the agent', () => {
    const { container } = strip({ ...working, middleSeen: true });
    expect(rows(container)).toHaveLength(1);
    expect(screen.getByText('AIF Claude')).toBeInTheDocument();
  });

  it('keeps the title of the song', () => {
    const { container } = strip({ track: aTrack(), middleSeen: true });
    expect(rows(container)).toHaveLength(1);
    expect(screen.getByText('Evening Porch')).toBeInTheDocument();
  });
});
