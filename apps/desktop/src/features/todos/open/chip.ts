/** The small round buttons of an open todo (date, reminder, repeat). */
const BASE =
  'flex h-[30px] max-w-full items-center gap-1.5 rounded-full px-3 text-[12px] whitespace-nowrap transition-colors';

/** `set` when there is something to say, `due` for the date, which is the one that matters most. */
export const chip = (look: 'empty' | 'set' | 'due'): string =>
  `${BASE} ${
    look === 'due'
      ? 'bg-clay-soft text-clay-text font-semibold'
      : `bg-raised hover:bg-ink/20 aria-expanded:bg-ink/20 ${look === 'set' ? 'text-ink' : 'text-ink-2 hover:text-ink'}`
  }`;
