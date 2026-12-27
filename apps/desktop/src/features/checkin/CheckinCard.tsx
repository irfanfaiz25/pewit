import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { usePanelSize } from '@/features/panel/panelSize';
import type { Checkin, Draft, Format } from '@/lib/ipc/data';
import type { CheckinsState } from './useCheckins';

const FORMATS: readonly Format[] = ['text', 'markdown', 'slack'];

/** One item per line; blank lines are ignored when it is stored. */
const toLines = (text: string): string[] => text.split('\n');
const fromLines = (lines: string[]): string => lines.join('\n');

interface SectionFieldProps {
  title: string;
  hint: string;
  value: string;
  rows: number;
  onChange: (value: string) => void;
}

/** A section of the draft: a text area, with its name beside it where there is room. */
function SectionField({ title, hint, value, rows, onChange }: SectionFieldProps) {
  const wide = usePanelSize() === 'wide';
  return (
    <label className={wide ? 'flex items-start gap-3.5' : 'flex flex-col gap-1'}>
      <span
        className={`text-[13px] font-semibold ${wide ? 'w-[88px] shrink-0 pt-2.5 text-right' : ''}`}
      >
        {title}
      </span>
      <textarea
        value={value}
        rows={rows}
        placeholder={hint}
        onChange={(event) => onChange(event.target.value)}
        className="field bg-field text-ink placeholder:text-field-hint min-w-0 flex-1 resize-y rounded-xl px-3.5 py-2.5 text-[13px] leading-5"
      />
    </label>
  );
}

interface CheckinCardProps {
  checkin: Checkin;
  checkins: CheckinsState;
}

/**
 * A draft check-in: each section is text you can edit (one item per line), then Copy it in a
 * format for chat or a document, and Save it to the history. Nothing leaves the Mac by itself.
 */
export function CheckinCard({ checkin, checkins }: CheckinCardProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft>(checkin.draft);
  const [format, setFormat] = useState<Format>(checkin.format);
  const [status, setStatus] = useState<'copied' | 'copyFailed' | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setStatus(null);
  };

  const copy = async () => {
    setBusy(true);
    const text = await checkins.textOf(checkin.id, draft, format);
    setBusy(false);
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('copyFailed');
    }
  };

  const save = async () => {
    setBusy(true);
    await checkins.finish(checkin.id, draft);
    setBusy(false);
  };

  return (
    <section aria-label={checkin.templateName} className="flex shrink-0 flex-col gap-2.5">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-semibold">{checkin.templateName}</h3>
        {checkin.late && <span className="text-ink-2 text-[12px]">{t('checkin.late')}</span>}
      </header>

      {checkin.sections.map((section) =>
        section === 'notes' ? (
          <SectionField
            key={section}
            title={t(`checkin.section.${section}`)}
            hint={t('checkin.notesHint')}
            value={draft.notes}
            rows={2}
            onChange={(notes) => change({ notes })}
          />
        ) : (
          <SectionField
            key={section}
            title={t(`checkin.section.${section}`)}
            hint={t('checkin.linesHint')}
            value={fromLines(draft[section])}
            rows={Math.max(2, Math.min(6, draft[section].length + 1))}
            onChange={(text) => change({ [section]: toLines(text) })}
          />
        ),
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          look="text"
          label={t('checkin.format.label')}
          options={FORMATS}
          value={format}
          onChange={setFormat}
          renderOption={(option) => t(`checkin.format.${option}`)}
        />
        <div className="ml-auto flex items-center gap-2">
          <PillButton disabled={busy} onClick={() => void checkins.discard(checkin.id)}>
            {t('checkin.discard')}
          </PillButton>
          <PillButton disabled={busy} onClick={() => void save()}>
            {t('checkin.save')}
          </PillButton>
          <PillButton tone="ember" disabled={busy} onClick={() => void copy()}>
            {t('checkin.copy')}
          </PillButton>
        </div>
      </div>
      <p role="status" className="text-ink-2 min-h-4 text-right text-[12px]">
        {status ? t(`checkin.${status}`) : ''}
      </p>
    </section>
  );
}
