import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { errorMessageKey } from '@/lib/ipc/data';
import type { FindingCardApi, FindingKind, MarkKind } from '@/lib/ipc/findings';
import { CardTalk } from './CardTalk';
import { MarkCanvas } from './MarkCanvas';
import type { PageOffer } from '../page';
import { PlaceFields } from './PlaceFields';
import { ProjectChoice } from './ProjectChoice';
import { middleMark } from './marks';
import type { FindingCard } from './useFindingCard';

const TOOLS: readonly { kind: MarkKind; icon: IconName }[] = [
  { kind: 'box', icon: 'square' },
  { kind: 'arrow', icon: 'arrowUp' },
  { kind: 'cover', icon: 'cover' },
];
const KINDS: readonly FindingKind[] = ['issue', 'idea', 'question'];
const FIELD =
  'bg-field text-ink placeholder:text-field-hint w-full shrink-0 rounded-lg px-3 outline-none select-text';

interface FindingCardViewProps {
  card: FindingCard;
  /** Why there is no picture, when one was asked for. */
  problem: 'permission' | 'picture' | null;
  /** The browser that may be asked for its page. */
  offer: PageOffer | null;
  api: Pick<FindingCardApi, 'openPermission' | 'browserPage' | 'openAutomation'>;
}

/**
 * The card of a finding (D-155): the picture with its marks, one sentence, and where it goes. Enter saves; Esc closes
 * and keeps a draft of anything written.
 */
export function FindingCardView({ card, problem, offer, api }: FindingCardViewProps) {
  const { t } = useTranslation();
  const [tool, setTool] = useState<MarkKind>('box');
  const [selected, setSelected] = useState<number | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLElement>(null);
  const ready = card.phase === 'ready';
  const { undo, redo, save, leave, setMarks, edit } = card;
  const { urgent } = card.form;

  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready]);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const target = event.target as Element;
      // The field for a new project's name has its own Enter and Esc.
      if (target.closest('[data-own-keys]')) return;
      const inField = event.target instanceof HTMLInputElement;
      if (event.key === 'Escape') {
        event.preventDefault();
        void leave();
      } else if (event.key === 'Enter' && (event.metaKey || inField)) {
        event.preventDefault();
        void save();
      } else if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'u') {
        event.preventDefault();
        edit({ urgent: !urgent });
      } else if (event.metaKey && event.key.toLowerCase() === 'z' && !inField) {
        // In a field the keys undo the typing, as everywhere.
        event.preventDefault();
        setSelected(null);
        if (event.shiftKey) redo();
        else undo();
        node.focus();
      } else if (
        event.key.length === 1 &&
        event.key !== ' ' &&
        !event.metaKey &&
        !event.ctrlKey &&
        (target === node || target.closest('.mark'))
      ) {
        // After drawing, typing goes on in the sentence without a click there first.
        title.current?.focus();
      }
    };
    node.addEventListener('keydown', onKey);
    return () => node.removeEventListener('keydown', onKey);
  }, [leave, save, undo, redo, edit, urgent]);

  if (card.phase !== 'ready' || !card.finding) {
    return (
      <main ref={root} tabIndex={-1} className="finding-card items-center justify-center">
        {card.phase === 'gone' && (
          <>
            <p role="alert" className="text-[14px]">
              {t('findings.card.gone')}
            </p>
            <PillButton onClick={() => void leave()}>{t('findings.card.close')}</PillButton>
          </>
        )}
      </main>
    );
  }

  const { finding, form, marks, picture } = card;
  const drawable = finding.picture !== null && picture !== null && picture !== 'gone';
  const words = card.error
    ? t(errorMessageKey(card.error), { defaultValue: t('errors.unknown') })
    : '';

  return (
    <main ref={root} tabIndex={-1} className="finding-card" aria-label={t('findings.card.label')}>
      <header data-tauri-drag-region className="flex h-7 shrink-0 items-center gap-1">
        {finding.picture ? (
          <div role="toolbar" aria-label={t('findings.card.tools')} className="flex gap-1">
            {TOOLS.map(({ kind, icon }) => (
              <IconButton
                key={kind}
                icon={icon}
                label={t(`findings.card.tool.${kind}`)}
                aria-pressed={tool === kind}
                disabled={!drawable}
                onClick={(event) => {
                  setTool(kind);
                  // From the keyboard there is no drag, so the tool puts a mark in the middle to move from there.
                  if (event.detail !== 0) return;
                  setMarks([...marks, middleMark(kind)]);
                  setSelected(marks.length);
                  requestAnimationFrame(() =>
                    root.current?.querySelectorAll<SVGGElement>('.mark')[marks.length]?.focus(),
                  );
                }}
                className={`rounded-full ${tool === kind ? 'bg-raised text-ink' : ''}`}
              />
            ))}
            <IconButton
              icon="undo"
              label={t('findings.card.undo')}
              tip={`${t('findings.card.undo')} (⌘Z)`}
              disabled={!card.canUndo}
              onClick={() => {
                setSelected(null);
                undo();
              }}
              className="ml-2 disabled:opacity-40"
            />
            <IconButton
              icon="redo"
              label={t('findings.card.redo')}
              tip={`${t('findings.card.redo')} (⇧⌘Z)`}
              disabled={!card.canRedo}
              onClick={() => {
                setSelected(null);
                redo();
              }}
              className="disabled:opacity-40"
            />
            {selected !== null && (
              <IconButton
                icon="trash"
                label={t('findings.card.removeMark')}
                onClick={() => {
                  setMarks(marks.filter((_, index) => index !== selected));
                  setSelected(null);
                }}
              />
            )}
          </div>
        ) : (
          <p data-tauri-drag-region className="text-[13px] font-semibold">
            {t('findings.card.label')}
          </p>
        )}
        <span data-tauri-drag-region className="min-w-3 flex-1 self-stretch" />
        {finding.app && (
          <span data-tauri-drag-region className="text-ink-2 max-w-[160px] truncate text-[12px]">
            {finding.app}
          </span>
        )}
        <IconButton
          icon="close"
          label={t(finding.state === 'draft' ? 'findings.card.closeDraft' : 'findings.card.close')}
          tip={`${t('findings.card.close')} (Esc)`}
          onClick={() => void leave()}
        />
      </header>

      {problem && (
        <div role="alert" className="bg-card flex shrink-0 items-center gap-3 rounded-lg px-3 py-2">
          <p className="min-w-0 flex-1 text-[12px]">{t(`findings.card.problem.${problem}`)}</p>
          {problem === 'permission' && (
            <PillButton size="sm" onClick={() => void api.openPermission().catch(() => undefined)}>
              {t('findings.card.openPermission')}
            </PillButton>
          )}
        </div>
      )}

      {finding.picture && (
        <div className="bg-sunken grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg">
          {picture === 'gone' ? (
            <p className="text-ink-2 text-[13px]">{t('findings.pictureGone')}</p>
          ) : (
            picture && (
              <MarkCanvas
                src={picture}
                width={finding.picture.width}
                height={finding.picture.height}
                marks={marks}
                tool={tool}
                selected={selected}
                onSelect={setSelected}
                onChange={setMarks}
                onRemoved={() => title.current?.focus()}
              />
            )
          )}
          <p id="mark-keys" className="sr-only">
            {t('findings.card.markKeys')}
          </p>
        </div>
      )}

      {finding.talk.length > 0 && <CardTalk finding={finding} onReply={card.reply} />}

      <input
        ref={title}
        value={form.title}
        maxLength={300}
        onChange={(event) => card.edit({ title: event.target.value })}
        aria-label={t('findings.card.title')}
        aria-invalid={card.error?.code === 'invalid' && card.error.field === 'title'}
        placeholder={t(`findings.card.titleOf.${form.kind}`)}
        className={`${FIELD} h-10 text-[15px]`}
      />
      <input
        value={form.expected}
        maxLength={1000}
        onChange={(event) => card.edit({ expected: event.target.value })}
        aria-label={t('findings.card.expected')}
        placeholder={t('findings.card.expectedHint')}
        className={`${FIELD} h-9 text-[13px]`}
      />
      <PlaceFields card={card} offer={offer} api={api} field={FIELD} />

      <div className="flex h-7 shrink-0 items-center gap-4">
        <SegmentedControl
          look="text"
          label={t('findings.card.kind')}
          options={KINDS}
          value={form.kind}
          onChange={(kind) => card.edit({ kind })}
          renderOption={(kind) => t(`findings.kind.${kind}`)}
        />
        <p
          role={words ? 'alert' : 'status'}
          title={words || undefined}
          className="text-warning min-w-0 flex-1 truncate text-right text-[12px]"
        >
          {words}
        </p>
        <span className="flex shrink-0 items-center gap-2 text-[12px]" title="⌘U">
          <span aria-hidden="true" className={urgent ? 'text-warning font-semibold' : 'text-ink-2'}>
            {t('findings.urgent')}
          </span>
          <Switch
            checked={urgent}
            onChange={(next) => edit({ urgent: next })}
            label={t('findings.urgent')}
          />
        </span>
      </div>
      {card.uncovered && (
        <div role="alert" className="bg-card flex shrink-0 items-center gap-2 rounded-lg px-3 py-2">
          <p className="min-w-0 flex-1 text-[12px]">{t('findings.card.uncovered')}</p>
          <PillButton size="sm" disabled={card.saving} onClick={() => void leave()}>
            {t('findings.card.later')}
          </PillButton>
          <PillButton
            size="sm"
            tone="ember"
            disabled={card.saving}
            onClick={() => void card.updateLinks()}
          >
            {t('share.update')}
          </PillButton>
        </div>
      )}
      <footer className="flex shrink-0 items-center gap-3">
        <ProjectChoice
          spaces={card.spaces}
          projects={card.projects}
          spaceId={form.spaceId}
          projectId={form.projectId}
          onChoose={card.choose}
          onCreate={card.createProject}
        />
        {!card.uncovered && (
          <PillButton
            tone="ember"
            disabled={card.saving}
            onClick={() => void save()}
            className="ml-auto"
            title="↵"
          >
            {t('findings.card.save')}
          </PillButton>
        )}
      </footer>
    </main>
  );
}
