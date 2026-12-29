import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { errorMessageKey, type Format, type Section, type Template } from '@/lib/ipc/data';
import { STANDUP_PRESET, type CheckinTemplates } from './useCheckinTemplates';

const FORMATS: readonly Format[] = ['text', 'markdown', 'slack'];
const SECTIONS: readonly Section[] = ['done', 'plan', 'blockers', 'notes'];
/** Monday first: bit 0 is Monday. */
const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;

interface Props {
  checkins: CheckinTemplates;
}

function TemplateEditor({
  template,
  checkins,
}: {
  template: Template;
  checkins: CheckinTemplates;
}) {
  const { t, i18n } = useTranslation();
  // 2024-01-01 is a Monday; format the seven days of that week in the language of the app. Both in UTC: west of it the local
  // day of that instant is still the one before (KI-061).
  const dayName = (day: number) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, 1 + day)),
    );
  const toggleDay = (day: number) => {
    const days = template.days ^ (1 << day);
    if (days !== 0) void checkins.change(template.id, { days });
  };
  const toggleSection = (section: Section) => {
    const sections = template.sections.includes(section)
      ? template.sections.filter((item) => item !== section)
      : SECTIONS.filter((item) => item === section || template.sections.includes(item));
    if (sections.length > 0) void checkins.change(template.id, { sections });
  };

  return (
    <li className="bg-card border-line flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <input
          defaultValue={template.name}
          aria-label={t('settings.checkin.name')}
          maxLength={60}
          onBlur={(event) => {
            const name = event.target.value.trim();
            if (name && name !== template.name) void checkins.change(template.id, { name });
          }}
          className="field bg-raised border-line min-w-0 flex-1 rounded-md border px-2 py-1 text-[14px] font-medium outline-none"
        />
        <Switch
          label={t('settings.checkin.enabled', { name: template.name })}
          checked={template.enabled}
          onChange={(enabled) => void checkins.change(template.id, { enabled })}
        />
      </div>

      <div role="group" aria-label={t('settings.checkin.days')} className="flex flex-wrap gap-1">
        {DAYS.map((day) => (
          <button
            key={day}
            type="button"
            aria-pressed={(template.days & (1 << day)) !== 0}
            onClick={() => toggleDay(day)}
            className={`h-7 rounded-md border px-2 text-[12px] ${
              (template.days & (1 << day)) !== 0
                ? 'bg-clay text-on-clay border-transparent font-semibold'
                : 'border-line text-ink-2'
            }`}
          >
            {dayName(day)}
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-[13px]">
        <span className="text-ink-2">{t('settings.checkin.time')}</span>
        <input
          type="time"
          defaultValue={template.time}
          onBlur={(event) => {
            if (event.target.value && event.target.value !== template.time) {
              void checkins.change(template.id, { time: event.target.value });
            }
          }}
          className="field bg-raised border-line rounded-md border px-2 py-1 text-[13px] outline-none"
        />
      </label>

      <div
        role="group"
        aria-label={t('settings.checkin.sections')}
        className="flex flex-wrap gap-1"
      >
        {SECTIONS.map((section) => (
          <button
            key={section}
            type="button"
            aria-pressed={template.sections.includes(section)}
            onClick={() => toggleSection(section)}
            className={`h-7 rounded-md border px-2 text-[12px] ${
              template.sections.includes(section)
                ? 'bg-clay text-on-clay border-transparent font-semibold'
                : 'border-line text-ink-2'
            }`}
          >
            {t(`checkin.section.${section}`)}
          </button>
        ))}
      </div>

      <SegmentedControl
        label={t('settings.checkin.format')}
        options={FORMATS}
        value={template.format}
        onChange={(format) => void checkins.change(template.id, { format })}
        renderOption={(option) => t(`checkin.format.${option}`)}
      />

      <button
        type="button"
        onClick={() => void checkins.remove(template.id)}
        className="text-warning w-fit text-[12px]"
      >
        {t('settings.checkin.delete', { name: template.name })}
      </button>
    </li>
  );
}

/** Settings, Check-in: when a check-in is made, from which sections, and in which format. */
export function CheckinSettingsSection({ checkins }: Props) {
  const { t } = useTranslation();
  const { templates, error } = checkins;
  return (
    <section aria-label={t('settings.tabs.checkin')} className="flex flex-col gap-4">
      <p className="text-ink-2 text-[13px]">{t('settings.checkin.hint')}</p>
      {templates?.length === 0 && (
        <p className="text-ink-2 text-[13px]">{t('settings.checkin.none')}</p>
      )}
      <ul aria-label={t('settings.tabs.checkin')} className="flex flex-col gap-3">
        {templates?.map((template) => (
          <TemplateEditor key={template.id} template={template} checkins={checkins} />
        ))}
      </ul>
      <button
        type="button"
        onClick={() =>
          void checkins.add({ ...STANDUP_PRESET, name: t('settings.checkin.presetName') })
        }
        className="border-line h-9 w-fit rounded-md border px-3 text-[13px] font-medium"
      >
        {t('settings.checkin.addStandup')}
      </button>
      <p role="alert" className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') }) : ''}
      </p>
    </section>
  );
}
