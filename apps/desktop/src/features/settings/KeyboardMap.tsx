import { useTranslation } from 'react-i18next';
import { KeyHint } from '@/components/ui/KeyHint';
import { KEYBOARD_MAP } from './keyList';

/** The list of every keyboard shortcut, as a read-only reference. */
export function KeyboardMap() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="keyboard-map-title" className="flex flex-col gap-4">
      <div>
        <h2 id="keyboard-map-title" className="font-serif text-[20px] leading-6 font-semibold">
          {t('settings.keys.title')}
        </h2>
        <p className="text-ink-2 text-[12px]">{t('settings.keys.hint')}</p>
      </div>
      {KEYBOARD_MAP.map(({ group, rows }) => (
        <div key={group}>
          <h3 className="text-ink-2 mb-1 font-mono text-[11px] tracking-widest uppercase">
            {t(`settings.keys.groups.${group}`)}
          </h3>
          <ul aria-label={t(`settings.keys.groups.${group}`)}>
            {rows.map((row) => (
              <li
                key={row.id}
                className="border-line flex items-center justify-between gap-3 border-b py-1.5 last:border-b-0"
              >
                <span className="text-[13px]">{t(`settings.keys.${group}.${row.id}`)}</span>
                <span className="flex shrink-0 flex-wrap justify-end gap-1">
                  {row.keys.map((keys) => (
                    <KeyHint key={keys}>{keys}</KeyHint>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
