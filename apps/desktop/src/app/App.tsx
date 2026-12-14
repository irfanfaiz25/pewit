import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES, type Language } from '@/lib/i18n';
import { THEME_PREFERENCES, applyTheme, type ThemePreference } from '@/lib/theme';

const PILLS = ['sage', 'butter', 'lilac', 'peach', 'sky', 'rose', 'teal', 'stone'] as const;

interface SegmentedProps<T extends string> {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  renderOption: (option: T) => string;
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  renderOption,
}: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <span className="text-ink-2 text-[12px]">{label}</span>
      <div className="bg-sunken border-line flex gap-0.5 rounded-md border p-0.5">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            className={`h-7 rounded-sm px-3 text-[12px] font-medium transition-colors ${
              option === value ? 'bg-raised text-ink shadow-sm' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {renderOption(option)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function App() {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useState<ThemePreference>('system');
  const [done, setDone] = useState(false);

  const changeTheme = (next: ThemePreference) => {
    setTheme(next);
    applyTheme(next);
  };

  return (
    <main className="mx-auto flex h-full max-w-[640px] flex-col gap-8 px-8 py-10">
      <header>
        <p className="text-ink-2 font-mono text-[11px] tracking-widest uppercase">
          {t('foundation.badge')}
        </p>
        <h1 className="mt-2 font-serif text-[40px] leading-[44px] font-semibold tracking-tight">
          {t('app.name')}
        </h1>
        <p className="text-ink-2 mt-1 text-[14px]">{t('app.tagline')}</p>
      </header>

      <div className="flex flex-wrap items-center gap-6">
        <Segmented
          label={t('foundation.themeLabel')}
          options={THEME_PREFERENCES}
          value={theme}
          onChange={changeTheme}
          renderOption={(option) => t(`theme.${option}`)}
        />
        <Segmented<Language>
          label={t('foundation.languageLabel')}
          options={SUPPORTED_LANGUAGES}
          value={i18n.language as Language}
          onChange={(next) => void i18n.changeLanguage(next)}
          renderOption={(option) => t(`language.${option}`)}
        />
      </div>

      <section aria-labelledby="sample-title">
        <h2 id="sample-title" className="font-serif text-[28px] leading-8 italic">
          {t('foundation.sampleTitle')}
        </h2>
        <div
          className={`bg-card mt-3 flex h-12 items-center gap-3 rounded-lg border px-3 ${
            done ? 'border-line-subtle' : 'border-clay'
          }`}
        >
          <button
            type="button"
            role="checkbox"
            aria-checked={done}
            aria-label={t('foundation.sampleTodo')}
            onClick={() => setDone((value) => !value)}
            className={`h-[18px] w-[18px] shrink-0 rounded-sm border-[1.5px] ${
              done ? 'bg-clay border-clay' : 'border-ink-2'
            }`}
          />
          <span className={`flex-1 truncate text-[14px] ${done ? 'text-ink-3 line-through' : ''}`}>
            {t('foundation.sampleTodo')}
          </span>
          <span className="bg-clay-soft text-clay-text rounded-full px-2.5 py-0.5 font-mono text-[11px]">
            {t('foundation.sampleDue')}
          </span>
        </div>
      </section>

      <section aria-labelledby="pills-title">
        <h2 id="pills-title" className="font-serif text-[20px] leading-6 italic">
          {t('foundation.pillsTitle')}
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {PILLS.map((name) => (
            <li
              key={name}
              style={{ background: `var(--pill-${name}-bg)`, color: `var(--pill-${name}-fg)` }}
              className="rounded-full px-3 py-1 text-[11px] font-semibold"
            >
              {t(`pill.${name}`)}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
