import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { matchSections, SETTINGS_GROUPS, type SettingsSection } from './settingsSections';

const itemId = (id: SettingsSection) => `settings-nav-${id}`;
const panelId = (id: SettingsSection) => `settings-panel-${id}`;

interface SettingsLayoutProps {
  active: SettingsSection;
  onChange: (id: SettingsSection) => void;
  /** A line under a section's title about where it stands ("2 agents"); absent when there is none. */
  status?: Partial<Record<SettingsSection, string>>;
  /** Puts a section back to its defaults. A section without one shows no reset. */
  onReset?: Partial<Record<SettingsSection, () => void>>;
  /** A dot on a section that has something to look at; the words say what, for VoiceOver. */
  attention?: Partial<Record<SettingsSection, string>>;
  children: ReactNode;
}

/**
 * Settings: a sidebar of sections with a search, and the chosen section beside it. The sections
 * come from one list (`settingsSections.ts`). Up and Down (and Home and End) move between them;
 * `⌘F` goes to the search. Narrow, the sidebar shows only the icons.
 */
export function SettingsLayout({
  active,
  onChange,
  status,
  onReset,
  attention,
  children,
}: SettingsLayoutProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState<SettingsSection | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const items = useRef(new Map<SettingsSection, HTMLButtonElement>());

  const shown = matchSections(
    query,
    (id) => `${t(`settings.tabs.${id}`)} ${t(`settings.keywords.${id}`)}`,
  );

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (id: SettingsSection) => {
    setConfirming(null);
    onChange(id);
  };

  const onItemKeyDown = (event: KeyboardEvent) => {
    const at = shown.findIndex((section) => section.id === active);
    let next: SettingsSection | undefined;
    if (event.key === 'ArrowDown') next = shown[(at + 1) % shown.length]?.id;
    else if (event.key === 'ArrowUp') next = shown[(at - 1 + shown.length) % shown.length]?.id;
    else if (event.key === 'Home') next = shown[0]?.id;
    else if (event.key === 'End') next = shown[shown.length - 1]?.id;
    if (!next) return;
    event.preventDefault();
    go(next);
    items.current.get(next)?.focus();
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && shown[0]) {
      event.preventDefault();
      go(shown[0].id);
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      setQuery('');
    } else if (event.key === 'ArrowDown' && shown[0]) {
      event.preventDefault();
      items.current.get(shown.find((section) => section.id === active)?.id ?? shown[0].id)?.focus();
    }
  };

  const reset = onReset?.[active];

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <nav
        aria-label={t('settings.nav.label')}
        className="flex w-[168px] shrink-0 flex-col gap-3 max-[700px]:w-10"
      >
        <input
          ref={search}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKeyDown}
          aria-label={t('settings.nav.search')}
          placeholder={t('settings.nav.search')}
          className="border-line bg-field placeholder:text-field-hint focus-visible:outline-clay h-8 rounded-md border px-2 text-[13px] max-[700px]:hidden"
        />
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {SETTINGS_GROUPS.map((group) => {
            const inGroup = shown.filter((section) => section.group === group);
            if (inGroup.length === 0) return null;
            return (
              <div key={group} role="group" aria-label={t(`settings.nav.groups.${group}`)}>
                {group !== 'about' && (
                  <p className="text-ink-2 mb-1 px-2 font-mono text-[11px] tracking-widest uppercase max-[700px]:sr-only">
                    {t(`settings.nav.groups.${group}`)}
                  </p>
                )}
                <ul className="flex flex-col gap-0.5">
                  {inGroup.map((section) => (
                    <li key={section.id}>
                      <button
                        ref={(node) => {
                          if (node) items.current.set(section.id, node);
                          else items.current.delete(section.id);
                        }}
                        id={itemId(section.id)}
                        type="button"
                        aria-current={section.id === active ? 'page' : undefined}
                        aria-label={
                          attention?.[section.id]
                            ? `${t(`settings.tabs.${section.id}`)}, ${attention[section.id]}`
                            : t(`settings.tabs.${section.id}`)
                        }
                        title={t(`settings.tabs.${section.id}`)}
                        tabIndex={section.id === active ? 0 : -1}
                        onKeyDown={onItemKeyDown}
                        onClick={() => go(section.id)}
                        className={`relative flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] ${
                          section.id === active
                            ? 'bg-sunken text-ink font-semibold'
                            : 'text-ink-2 hover:text-ink hover:bg-sunken'
                        }`}
                      >
                        <Icon name={section.icon} size="sm" aria-hidden="true" />
                        <span className="truncate max-[700px]:sr-only">
                          {t(`settings.tabs.${section.id}`)}
                        </span>
                        {attention?.[section.id] && (
                          <span
                            aria-hidden="true"
                            className="bg-clay ml-auto h-1.5 w-1.5 shrink-0 rounded-full max-[700px]:absolute max-[700px]:top-1 max-[700px]:right-1"
                          />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {shown.length === 0 && (
            <p role="status" className="text-ink-2 px-2 text-[12px]">
              {t('settings.nav.noMatch')}
            </p>
          )}
        </div>
      </nav>

      <div
        id={panelId(active)}
        role="region"
        aria-labelledby={`${panelId(active)}-title`}
        className="-mx-1 flex min-h-0 min-w-0 max-w-[600px] flex-1 flex-col gap-6 overflow-y-auto px-1 pb-4"
      >
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={`${panelId(active)}-title`} className="font-serif text-[24px] font-semibold">
              {t(`settings.tabs.${active}`)}
            </h2>
            {status?.[active] && <p className="text-ink-2 mt-0.5 text-[12px]">{status[active]}</p>}
          </div>
          {reset &&
            (confirming === active ? (
              <div className="flex shrink-0 items-center gap-2 text-[12px]">
                <button
                  type="button"
                  className="text-warning font-medium"
                  onClick={() => {
                    reset();
                    setConfirming(null);
                  }}
                >
                  {t('settings.nav.resetConfirm')}
                </button>
                <button type="button" className="text-ink-2" onClick={() => setConfirming(null)}>
                  {t('settings.nav.resetCancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="text-ink-2 hover:text-ink shrink-0 text-[12px]"
                onClick={() => setConfirming(active)}
              >
                {t('settings.nav.reset')}
              </button>
            ))}
        </header>
        {children}
      </div>
    </div>
  );
}
