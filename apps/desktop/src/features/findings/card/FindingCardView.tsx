import { useCallback, useEffect, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { errorMessageKey } from '@/lib/ipc/data';
import type { FindingCardApi, FindingKind, MarkKind, StillShown } from '@/lib/ipc/findings';
import { useDroppedPictures, usePastedPictures } from '../filePictures';
import { CardPictures } from './CardPictures';
import { CardTalk } from './CardTalk';
import { ExpectedField, useExpectedHint } from './ExpectedField';
import { MarkCanvas } from './MarkCanvas';
import type { PageOffer } from '../page';
import { PlaceFields } from './PlaceFields';
import { ProjectChoice } from './ProjectChoice';
import { QuietButton } from './QuietButton';
import { MAX_MARKS, countedAgain, middleMark, numberMark, written, type Writing } from './marks';
import type { FindingCard } from './useFindingCard';

const TOOLS: readonly { kind: MarkKind; icon: IconName }[] = [
  { kind: 'box', icon: 'square' },
  { kind: 'arrow', icon: 'arrowUp' },
  { kind: 'number', icon: 'number' },
  { kind: 'text', icon: 'text' },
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
  api: Pick<FindingCardApi, 'openPermission' | 'browserPage' | 'openAutomation' | 'makeRoom'>;
}

/** What a link still shows of what was covered or removed here, in one sentence. */
function stillShown({ uncovered, removed }: StillShown, count: number, t: TFunction, lang: string) {
  if (uncovered.length === 0) return t('findings.card.stillRemoved');
  const which = new Intl.ListFormat(lang, { type: 'conjunction' }).format(uncovered.map(String));
  const covers =
    count === 1
      ? t('findings.card.uncovered')
      : t('findings.card.uncoveredAt', { count: uncovered.length, which });
  return removed ? `${covers} ${t('findings.card.andRemoved')}` : covers;
}

/**
 * The card of a finding (D-155): its pictures with their marks, one sentence, and where it goes. Enter saves; Esc closes
 * and keeps a draft of anything written.
 */
export function FindingCardView({ card, problem, offer, api }: FindingCardViewProps) {
  const { t, i18n } = useTranslation();
  const [tool, setTool] = useState<MarkKind>('box');
  /** The mark that is chosen, and on which picture: on another one nothing is. */
  const [choice, setChoice] = useState<{ on: string; mark: number } | null>(null);
  const on = card.picture?.id;
  const selected = choice && choice.on === on ? choice.mark : null;
  const setSelected = useCallback(
    (mark: number | null) => setChoice(mark === null || !on ? null : { on, mark }),
    [on],
  );
  /** The text that is being written on that picture. */
  const [draftText, setDraftText] = useState<(Writing & { on: string }) | null>(null);
  const writing = draftText && draftText.on === on ? draftText : null;
  /** What was just done with a picture, for VoiceOver. */
  const [told, setTold] = useState('');
  /** What it should be is being written, so the card says how. */
  const [inExpected, setInExpected] = useState(false);
  const expectedHint = useExpectedHint(card.form.expected);
  const [moreLines, setMoreLines] = useState(0);
  const title = useRef<HTMLInputElement>(null);
  const undoRemoval = useRef<HTMLButtonElement>(null);
  const focusUndo = useRef(false);
  const root = useRef<HTMLElement>(null);
  const ready = card.phase === 'ready';
  const { undo, redo, save, leave, setMarks, edit, addPictures, removedAt } = card;
  const { zoom: zoomIn } = card;
  const zoom = useCallback(
    () =>
      zoomIn((at, count) =>
        count > 1 ? t('findings.pictures.at', { at, count }) : t('findings.zoom.one'),
      ),
    [zoomIn, t],
  );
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
      const inArea = target instanceof HTMLTextAreaElement;
      const inField = inArea || target instanceof HTMLInputElement;
      const newLine = inArea && event.shiftKey;
      if (event.key === 'Escape') {
        event.preventDefault();
        void leave();
      } else if (event.key === 'Enter' && (event.metaKey || (inField && !newLine))) {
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
      } else if (event.key === ' ' && (target === node || target.closest('.mark'))) {
        event.preventDefault();
        if (!event.repeat) zoom();
      } else if (
        event.key.length === 1 &&
        event.key !== ' ' &&
        !event.metaKey &&
        !event.ctrlKey &&
        (target === node || target.closest('.mark, [data-picture]'))
      ) {
        // After drawing, or choosing a picture, typing goes on in the sentence without a click there first.
        title.current?.focus();
      }
    };
    node.addEventListener('keydown', onKey);
    return () => node.removeEventListener('keydown', onKey);
  }, [leave, save, undo, redo, edit, urgent, setSelected, zoom]);

  const count = card.pictures.length;
  const addFiles = useCallback(
    async (files: readonly Blob[]) => {
      await addPictures(files);
      title.current?.focus();
    },
    [addPictures],
  );
  usePastedPictures(addFiles);
  const { dropping, on: drops } = useDroppedPictures(addFiles);

  // The picture that had the focus is gone; the way back is the next stop.
  useEffect(() => {
    if (!focusUndo.current || !undoRemoval.current) return;
    focusUndo.current = false;
    undoRemoval.current.focus();
  });

  const failed = card.problem ?? problem;
  const id = card.finding?.id;
  const notice = failed !== null;
  // The window grows with the words, so the picture keeps its size. Also after another picture, which was given its own room.
  useEffect(() => {
    if (id && moreLines > 0) api.makeRoom(id, moreLines, notice).catch(() => undefined);
  }, [api, id, moreLines, notice, count]);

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

  const { finding, form, marks, picture, src } = card;
  const drawable = Boolean(picture && src);
  const add = () => {
    void card.takePicture().then(() => title.current?.focus());
  };
  const remove = (id: string) => {
    focusUndo.current = true;
    card.removePicture(id);
  };
  const move = (id: string, to: number) => {
    card.movePicture(id, to);
    setTold(t('findings.pictures.moved', { at: to + 1, count }));
  };
  const write = (next: Writing | null) =>
    setDraftText(next && picture ? { ...next, on: picture.id } : null);
  const focusMark = (index: number) =>
    requestAnimationFrame(() =>
      root.current?.querySelector<SVGGElement>(`.mark[data-index="${index}"]`)?.focus(),
    );
  /** The end of writing a text: with Enter the keys go on at the mark, or at the sentence when there is none. */
  const finish = (done: Writing, how: 'enter' | 'left') => {
    const next = written(marks, done);
    write(null);
    if (next !== marks) setMarks(next);
    const index = done.index ?? next.length - 1;
    const there =
      next.length > marks.length || (done.index !== null && next.length === marks.length);
    setSelected(there ? index : null);
    if (how !== 'enter') return;
    if (there) focusMark(index);
    else title.current?.focus();
  };
  /** Without a drag, as from the keyboard, a tool puts its mark in the middle to move from there. */
  const addInMiddle = (kind: MarkKind) => {
    if (marks.length >= MAX_MARKS) return;
    const middle = { x: 0.5, y: 0.5 };
    if (kind === 'text') {
      write({ index: null, at: middle, text: '' });
      return;
    }
    setMarks([...marks, kind === 'number' ? numberMark(marks, middle) : middleMark(kind)]);
    setSelected(marks.length);
    focusMark(marks.length);
  };
  const counted = countedAgain(marks);
  const words = card.error
    ? t(errorMessageKey(card.error), { defaultValue: t('errors.unknown') })
    : '';

  return (
    <main
      ref={root}
      tabIndex={-1}
      className="finding-card relative"
      aria-label={t('findings.card.label')}
      {...drops}
    >
      <header data-tauri-drag-region className="flex h-7 shrink-0 items-center gap-1">
        {picture ? (
          <div role="toolbar" aria-label={t('findings.card.tools')} className="flex gap-0.5">
            {TOOLS.map(({ kind, icon }) => (
              <IconButton
                key={kind}
                icon={icon}
                label={t(`findings.card.tool.${kind}`)}
                aria-pressed={tool === kind}
                disabled={!drawable}
                onClick={(event) => {
                  setTool(kind);
                  if (event.detail === 0) addInMiddle(kind);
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
            {counted !== marks && (
              <IconButton
                icon="listOrdered"
                label={t('findings.card.numberAgain')}
                onClick={() => {
                  setMarks(counted);
                  setTold(t('findings.card.numberedAgain'));
                }}
              />
            )}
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
        {picture && (
          <IconButton
            icon="expand"
            label={t('findings.zoom.open')}
            tip={`${t('findings.zoom.open')} (${t('findings.zoom.space')})`}
            disabled={!drawable}
            onClick={zoom}
            className="disabled:opacity-40"
          />
        )}
        {/* With a mark chosen the bin beside the tools is for the mark: one thing to remove at a time. */}
        {count === 1 && picture && selected === null && (
          <QuietButton onClick={() => remove(picture.id)}>
            {t('findings.pictures.remove')}
          </QuietButton>
        )}
        {count < 2 && (
          <QuietButton
            aria-label={t('findings.pictures.add')}
            title={t('findings.pictures.addTip')}
            disabled={card.adding}
            onClick={add}
            className="flex items-center gap-1"
          >
            <Icon name="plus" className="h-3.5 w-3.5" />
            {t('findings.pictures.addShort')}
          </QuietButton>
        )}
        <IconButton
          icon="close"
          label={t(finding.state === 'draft' ? 'findings.card.closeDraft' : 'findings.card.close')}
          tip={`${t('findings.card.close')} (Esc)`}
          onClick={() => void leave()}
        />
      </header>

      {failed && (
        <div role="alert" className="bg-card flex shrink-0 items-center gap-3 rounded-lg px-3 py-2">
          <p className="min-w-0 flex-1 text-[12px]">{t(`findings.card.problem.${failed}`)}</p>
          {failed === 'permission' && (
            <PillButton size="sm" onClick={() => void api.openPermission().catch(() => undefined)}>
              {t('findings.card.openPermission')}
            </PillButton>
          )}
        </div>
      )}

      <div className="finding-body">
        {picture && (
          <div className="finding-picture">
            {src === null ? (
              <p className="text-ink-2 text-[13px]">{t('findings.pictureGone')}</p>
            ) : (
              src && (
                <MarkCanvas
                  key={picture.id}
                  src={src}
                  width={picture.width}
                  height={picture.height}
                  marks={marks}
                  tool={tool}
                  selected={selected}
                  onSelect={setSelected}
                  onChange={setMarks}
                  writing={writing}
                  onWriting={write}
                  onWritten={finish}
                  onRemoved={() => title.current?.focus()}
                />
              )
            )}
            <p id="mark-keys" className="sr-only">
              {t('findings.card.markKeys')}
            </p>
            <p id="pin-keys" className="sr-only">
              {t('findings.card.pinKeys')}
            </p>
          </div>
        )}

        <div className="finding-form">
          {count > 1 && <CardPictures card={card} onAdd={add} onRemove={remove} onMove={move} />}
          {removedAt !== null && (
            <p
              role="status"
              className="text-ink-2 flex h-5 shrink-0 items-center gap-3 text-[12px]"
            >
              {t('findings.pictures.removed', { at: removedAt })}
              <button
                ref={undoRemoval}
                type="button"
                onClick={() => {
                  card.bringBack();
                  title.current?.focus();
                }}
                className="text-clay-text font-semibold"
              >
                {t('findings.undo')}
              </button>
            </p>
          )}
          <p role="status" className="sr-only">
            {told}
          </p>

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
          <ExpectedField
            text={form.expected}
            onText={(expected) => card.edit({ expected })}
            onMoreLines={setMoreLines}
            onFocus={() => setInExpected(true)}
            onBlur={() => setInExpected(false)}
            field={FIELD}
          />
          <PlaceFields card={card} offer={offer} api={api} field={FIELD} />

          <div className="finding-kind">
            <SegmentedControl
              look="text"
              label={t('findings.card.kind')}
              options={KINDS}
              value={form.kind}
              onChange={(kind) => card.edit({ kind })}
              renderOption={(kind) => t(`findings.kind.${kind}`)}
            />
            <div className="finding-words">
              <p
                role={words ? 'alert' : 'status'}
                title={words || undefined}
                className="text-warning truncate"
              >
                {words}
              </p>
              {/* The field says it by itself to who cannot see it here. */}
              {!words && inExpected && (
                <p aria-hidden="true" className="text-ink-2 truncate tabular-nums">
                  {expectedHint}
                </p>
              )}
            </div>
            <span className="flex shrink-0 items-center gap-2 text-[12px]" title="⌘U">
              <span
                aria-hidden="true"
                className={urgent ? 'text-warning font-semibold' : 'text-ink-2'}
              >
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
            <div
              role="alert"
              className="bg-card flex shrink-0 items-center gap-2 rounded-lg px-3 py-2"
            >
              <p className="min-w-0 flex-1 text-[12px]">
                {stillShown(card.uncovered, count, t, i18n.language)}
              </p>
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
          <footer className="mt-auto flex shrink-0 items-center gap-3">
            <ProjectChoice
              spaces={card.spaces}
              projects={card.projects}
              spaceId={form.spaceId}
              projectId={form.projectId}
              onChoose={card.choose}
              onCreate={card.createProject}
              testing={card.testing}
            />
            {finding.app && (
              <span className="text-ink-2 max-w-[160px] min-w-0 truncate text-[12px]">
                {finding.app}
              </span>
            )}
            {!card.uncovered && (
              <PillButton
                tone="ember"
                disabled={card.saving || card.adding}
                onClick={() => void save()}
                className="ml-auto"
                title="↵"
              >
                {t('findings.card.save')}
              </PillButton>
            )}
          </footer>
        </div>
      </div>
      {dropping && (
        <div className="bg-notch/90 border-clay pointer-events-none absolute inset-0 grid place-items-center rounded-[20px] border-2 border-dashed text-[14px] font-semibold">
          {t('findings.pictures.drop')}
        </div>
      )}
    </main>
  );
}
