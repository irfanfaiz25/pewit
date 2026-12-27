import { useId, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { PrayerPlace } from '@/lib/ipc/prayer';
import { searchPlaces } from './places';

interface CityPickerProps {
  places: readonly PrayerPlace[];
  /** The chosen city; null when none is. */
  value: PrayerPlace | null;
  onChange: (place: PrayerPlace) => void;
}

const nameOf = (place: PrayerPlace) => `${place.name}, ${place.province}`;

/**
 * Finds a city by typing its name (the WAI-ARIA combobox pattern): arrows move, Enter chooses, Escape gives up and the chosen
 * city is there again.
 */
export function CityPicker({ places, value, onChange }: CityPickerProps) {
  const { t } = useTranslation();
  const id = useId();
  /** What is being typed; null while nobody is searching. */
  const [query, setQuery] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const found = query === null ? [] : searchPlaces(places, query);
  const active = found[Math.min(at, found.length - 1)];
  const searched = query !== null && query.trim() !== '';

  const choose = (place: PrayerPlace) => {
    setQuery(null);
    if (place.id !== value?.id) onChange(place);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && query !== null) {
      event.preventDefault();
      event.stopPropagation();
      setQuery(null);
    } else if (event.key === 'Enter' && active) {
      event.preventDefault();
      choose(active);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && found.length > 0) {
      event.preventDefault();
      const by = event.key === 'ArrowDown' ? 1 : -1;
      setAt((Math.min(at, found.length - 1) + by + found.length) % found.length);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div>
        <label htmlFor={`${id}-input`} className="text-[14px] font-medium">
          {t('settings.prayer.city.label')}
        </label>
        <p id={`${id}-hint`} className="text-ink-2 text-[12px]">
          {t('settings.prayer.city.hint')}
        </p>
      </div>
      <input
        id={`${id}-input`}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={found.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={active ? `${id}-${active.id}` : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        spellCheck={false}
        placeholder={t('settings.prayer.city.placeholder')}
        value={query ?? (value ? nameOf(value) : '')}
        // The chosen name is replaced by the first letter typed.
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setQuery(event.target.value);
          setAt(0);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setQuery(null)}
        className="border-line bg-card text-ink placeholder:text-ink-2 h-9 rounded-md border px-3 text-[13px]"
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={t('settings.prayer.city.found')}
        hidden={found.length === 0}
        className="border-line bg-card overflow-hidden rounded-md border"
      >
        {found.map((place) => (
          // The keys of the list are those of the field above, which keeps the focus.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <li
            key={place.id}
            id={`${id}-${place.id}`}
            role="option"
            aria-selected={place === active}
            // The field keeps the focus, so the press is not lost to its blur.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => choose(place)}
            className={`flex cursor-default items-baseline justify-between gap-3 px-3 py-1.5 text-[13px] ${
              place === active ? 'bg-clay-soft' : ''
            }`}
          >
            <span>{place.name}</span>
            <span className="text-ink-2 text-[12px]">
              {place.province} · {place.zone}
            </span>
          </li>
        ))}
      </ul>
      <p role="status" className="text-ink-2 text-[12px] empty:hidden">
        {searched && found.length === 0
          ? t('settings.prayer.city.none')
          : searched
            ? t('settings.prayer.city.count', { count: found.length })
            : ''}
      </p>
    </div>
  );
}
