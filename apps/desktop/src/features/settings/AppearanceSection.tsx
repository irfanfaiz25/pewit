import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { MARKDOWN_MARKS } from '@/lib/editorPrefs';
import { LANGUAGE_PREFERENCES } from '@/lib/ipc/appearance';
import { THEME_PREFERENCES } from '@/lib/theme';
import { ChoiceRow } from './ChoiceRow';
import type { AppearanceSettings } from './useAppearance';

/** Language, look and whether the editor shows its Markdown marks. */
export function AppearanceSection({ appearance }: { appearance: AppearanceSettings }) {
  const { t } = useTranslation();
  const current = appearance.appearance;

  return (
    <section aria-label={t('settings.tabs.appearance')} className="flex flex-col gap-4">
      <ChoiceRow label={t('settings.language.label')} hint={t('settings.language.hint')}>
        {current && (
          <SegmentedControl
            fill
            label={t('settings.language.label')}
            options={LANGUAGE_PREFERENCES}
            value={current.language}
            onChange={(language) => void appearance.change({ language })}
            renderOption={(language) => t(`settings.language.${language}`)}
          />
        )}
      </ChoiceRow>

      <ChoiceRow label={t('settings.theme.label')} hint={t('settings.theme.hint')}>
        {current && (
          <SegmentedControl
            fill
            label={t('settings.theme.label')}
            options={THEME_PREFERENCES}
            value={current.theme}
            onChange={(theme) => void appearance.change({ theme })}
            renderOption={(theme) => t(`theme.${theme}`)}
          />
        )}
      </ChoiceRow>
      <ChoiceRow label={t('settings.markdownMarks.label')} hint={t('settings.markdownMarks.hint')}>
        {current && (
          <SegmentedControl
            fill
            label={t('settings.markdownMarks.label')}
            options={MARKDOWN_MARKS}
            value={current.markdownMarks ?? 'editing'}
            onChange={(markdownMarks) => void appearance.change({ markdownMarks })}
            renderOption={(marks) => t(`settings.markdownMarks.${marks}`)}
          />
        )}
      </ChoiceRow>
      {appearance.failed && (
        <p role="alert" className="text-warning -mt-2 text-[12px]">
          {t('settings.appearanceFailed')}
        </p>
      )}
    </section>
  );
}
