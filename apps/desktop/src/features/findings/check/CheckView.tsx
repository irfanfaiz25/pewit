import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import { usePanelSize } from '@/features/panel/panelSize';
import { errorMessageKey } from '@/lib/ipc/data';
import type { Finding, FindingPicture } from '@/lib/ipc/findings';
import { PictureStrip } from '../PictureStrip';
import { isUrgent } from '../groups';
import { canOpen, shortAddress } from '../page';
import { isTall } from '../shape';
import { Talk } from '../talk/Talk';
import { usePicture } from '../usePicture';
import type { Check, CheckStep, Outcome } from './useCheck';

interface CheckViewProps {
  check: Check;
  /** A picture with its marks as a `data:` address, by its id: in full, and small. */
  picture: (pictureId: string) => Promise<string>;
  thumb: (pictureId: string) => Promise<string>;
  onOpenPage: (finding: Finding) => void;
  onOpenPermission: () => void;
  /** Brings the links here up to date; none when no link needs it. */
  onUpdateLinks: (() => void) | null;
}

/** Going through what is ready to check, one by one, and what came of it (D-164). */
export function CheckView(props: CheckViewProps) {
  const { step, summary } = props.check;
  // Another finding is another view: its picture and the focus start over.
  if (step) return <Step key={step.finding.id} {...props} step={step} />;
  return summary ? <Summary {...props} summary={summary} /> : null;
}

/** The heading takes the focus, so the keyboard and VoiceOver start at the new finding and not where the last one ended. */
function useFocusedHeading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return heading;
}

function Head({ children, onStop }: { children: ReactNode; onStop: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mb-2 flex h-7 shrink-0 items-center justify-between gap-3">
      <p className="text-ink-2 truncate text-[12px] tabular-nums">{children}</p>
      <IconButton icon="close" label={t('findings.check.stop')} onClick={onStop} />
    </div>
  );
}

/** Its one row is as high as it is, or a picture would be cut off at the bottom. */
const FRAME =
  'bg-card grid grid-cols-1 grid-rows-1 min-w-0 place-items-center overflow-hidden rounded-lg';
/**
 * Two pictures under each other must leave room for what is said about them. A tall one gets more, or it would be a thin strip
 * (D-203); the new one beside it is as high.
 */
const pictureHeight = (narrow: boolean, picture: FindingPicture | null) => {
  if (picture && isTall(picture)) return narrow ? 'h-60' : 'h-80';
  return narrow ? 'h-28' : 'h-40';
};

/** A picture that opens the viewer. */
function Closer({
  src,
  alt,
  onZoom,
  onLoad,
}: {
  src: string;
  alt: string;
  onZoom: () => void;
  onLoad?: (image: HTMLImageElement) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-label={t('findings.zoom.of', { picture: alt })}
      onClick={onZoom}
      className="group relative h-full w-full cursor-zoom-in"
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        onLoad={(event) => onLoad?.(event.currentTarget)}
        className="h-full w-full object-contain"
      />
      <span
        aria-hidden="true"
        title={t('findings.zoom.open')}
        className="bg-raised text-ink-2 group-hover:text-ink absolute right-1 bottom-1 grid h-6 w-6 place-items-center rounded-md"
      >
        <Icon name="expand" size="sm" />
      </span>
    </button>
  );
}

interface BeforeProps {
  title: string;
  picture: FindingPicture;
  /** Its place from 0, and how many there are. */
  at: number;
  count: number;
  load: CheckViewProps['picture'];
  onZoom: () => void;
}

/** One picture of the finding. Its words are beside it, so it only says what it is. */
function Before({ title, picture, at, count, load, onZoom }: BeforeProps) {
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  // Read again only for another picture, not for every new copy of the same finding.
  const src = usePicture(load, picture.id, picture.version);
  return (
    <figure className="flex min-w-0 flex-col gap-1">
      <div className={`${FRAME} ${pictureHeight(narrow, picture)}`}>
        {src ? (
          <Closer src={src} alt={t('findings.check.before', { title })} onZoom={onZoom} />
        ) : src === null ? (
          <span className="text-ink-2 px-3 text-center text-[12px]">
            {t('findings.pictureGone')}
          </span>
        ) : null}
      </div>
      <figcaption className="text-ink-2 text-[12px]">
        {count > 1 ? t('findings.check.thenAt', { at: at + 1, count }) : t('findings.check.then')}
      </figcaption>
    </figure>
  );
}

/** How it looks now: a picture that goes with "Still wrong", or the button to take one. */
function Now({ check, finding, onZoom }: { check: Check; finding: Finding; onZoom: () => void }) {
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  if (check.retaken === null) {
    // As high as the picture next to it; on its own it is only a button.
    const height = check.picture && !narrow ? pictureHeight(narrow, check.picture) : 'h-11';
    return (
      <button
        type="button"
        disabled={check.busy}
        onClick={check.retake}
        className={`${FRAME} ${height} border-line text-ink-2 hover:text-ink border border-dashed text-[13px] transition-colors disabled:opacity-50`}
      >
        <span className="flex items-center gap-2">
          <Icon name="camera" />
          {finding.pictures.length > 1
            ? t('findings.check.againAt', { at: check.pictureAt + 1 })
            : t(check.picture ? 'findings.check.again' : 'findings.check.take')}
        </span>
      </button>
    );
  }
  return (
    <figure className="flex min-w-0 flex-col gap-1">
      <div className={`${FRAME} ${pictureHeight(narrow, check.picture)}`}>
        <Closer
          src={check.retaken}
          alt={t('findings.check.after', { title: finding.title })}
          onZoom={onZoom}
          // In a narrow panel it is under the first one: what was just taken should be seen.
          onLoad={(image) => image.scrollIntoView({ block: 'nearest' })}
        />
      </div>
      <figcaption className="text-ink-2 flex min-w-0 items-center gap-3 text-[12px]">
        <span className="mr-auto truncate">{t('findings.check.now')}</span>
        <button
          type="button"
          disabled={check.busy}
          onClick={check.retake}
          className="hover:text-ink shrink-0"
        >
          {t('findings.check.again')}
        </button>
        <button
          type="button"
          disabled={check.busy}
          onClick={check.dropRetaken}
          className="hover:text-ink shrink-0"
        >
          {t('findings.check.drop')}
        </button>
      </figcaption>
    </figure>
  );
}

function Step({
  check,
  step,
  picture,
  thumb,
  onOpenPage,
  onOpenPermission,
}: CheckViewProps & { step: CheckStep }) {
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const heading = useFocusedHeading();
  const { finding, gone } = step;
  const { note, busy, problem } = check;
  const shown = check.picture;
  const count = finding.pictures.length;
  const covered = shown?.marks.some((mark) => mark.kind === 'cover') ?? false;
  const zoom = (now: boolean) =>
    check.zoom(now, (at, isNow) => {
      if (count < 2) return t(isNow ? 'findings.check.now' : 'findings.check.then');
      return isNow ? t('findings.zoom.nowAt', { at }) : t('findings.check.thenAt', { at, count });
    });
  const lines = [
    finding.expected &&
      t('findings.check.expected', {
        // A list starts on a line of its own.
        text: finding.expected.includes('\n') ? `\n${finding.expected}` : finding.expected,
      }),
    finding.returnNote &&
      finding.round > 1 &&
      t('findings.check.lastTime', { text: finding.returnNote }),
  ].filter(Boolean);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Head onStop={check.stop}>
        {t('findings.check.progress', { at: step.at, count: step.of })}
      </Head>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <div>
          <h3
            ref={heading}
            tabIndex={-1}
            className="text-[17px] leading-snug font-semibold break-words outline-none"
          >
            {finding.title}
          </h3>
          <p className="text-ink-2 mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 text-[12px]">
            {isUrgent(finding) && (
              <span className="text-warning font-semibold">{t('findings.urgent')}</span>
            )}
            <span className="break-words">
              {finding.markedBy
                ? t('findings.check.by', { name: finding.markedBy })
                : t('findings.check.byHand')}
            </span>
            {canOpen(finding.address) && (
              <button
                type="button"
                title={finding.address}
                onClick={() => onOpenPage(finding)}
                className="text-clay-text min-w-0 truncate font-semibold"
              >
                {t('findings.check.page', { address: shortAddress(finding.address) })}
              </button>
            )}
          </p>
          {lines.map((line) => (
            <p key={String(line)} className="mt-1 text-[13px] break-words whitespace-pre-line">
              {line}
            </p>
          ))}
        </div>
        {finding.talk.length > 0 && <Talk talk={finding.talk} />}
        {!gone && shown && count > 1 && (
          <PictureStrip
            pictures={finding.pictures}
            shown={shown.id}
            load={thumb}
            onShow={check.showPicture}
            isNew={check.isRetaken}
          />
        )}
        {!gone && (
          <div className={`grid gap-3 ${narrow || !shown ? '' : 'grid-cols-2'}`}>
            {shown && (
              <Before
                title={finding.title}
                picture={shown}
                at={check.pictureAt}
                count={count}
                load={picture}
                onZoom={() => zoom(false)}
              />
            )}
            <Now check={check} finding={finding} onZoom={() => zoom(true)} />
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-2 pt-3">
        {!gone && check.retaken !== null && covered && (
          <p className="text-ink-2 text-[12px]">{t('findings.check.covered')}</p>
        )}
        {gone ? (
          <>
            <p role="status" className="text-[13px]">
              {t('findings.check.gone')}
            </p>
            <div>
              <PillButton tone="ember" onClick={check.skip}>
                {t('findings.check.next')}
              </PillButton>
            </div>
          </>
        ) : note !== null ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              check.giveBack();
            }}
          >
            <input
              // The person just chose "Still wrong": the field is the answer to that.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              value={note}
              maxLength={1000}
              aria-label={t('findings.check.note')}
              placeholder={t('findings.check.note')}
              onChange={(event) => check.setNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                // Only the field closes, not the panel.
                event.preventDefault();
                event.stopPropagation();
                check.setNote(null);
              }}
              className={`bg-field text-ink placeholder:text-field-hint h-9 min-w-0 flex-1 rounded-lg px-3 text-[13px] ${narrow ? 'basis-full' : 'basis-40'}`}
            />
            <PillButton type="submit" tone="ember" disabled={busy}>
              {t('findings.check.return')}
            </PillButton>
            <PillButton disabled={busy} onClick={() => check.setNote(null)}>
              {t('findings.cancel')}
            </PillButton>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <PillButton
              tone={check.anyRetaken ? 'soft' : 'ember'}
              disabled={busy}
              onClick={check.close}
            >
              {t('findings.action.close')}
            </PillButton>
            <PillButton
              tone={check.anyRetaken ? 'ember' : 'soft'}
              disabled={busy}
              onClick={() => check.setNote('')}
            >
              {t('findings.action.stillWrong')}
            </PillButton>
            <PillButton className="ml-auto" disabled={busy} onClick={check.skip}>
              {t('findings.check.skip')}
            </PillButton>
          </div>
        )}
        {problem !== null && (
          <p role="alert" className="text-warning flex items-center gap-3 text-[12px]">
            <span className="min-w-0">
              {typeof problem === 'string'
                ? t(`findings.check.problem.${problem}`)
                : t(errorMessageKey(problem), { defaultValue: t('errors.unknown') })}
            </span>
            {problem === 'permission' && (
              <button
                type="button"
                onClick={onOpenPermission}
                className="text-clay-text shrink-0 font-semibold"
              >
                {t('findings.card.openPermission')}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

const OUTCOMES: readonly Outcome[] = ['done', 'returned', 'skipped', 'gone'];

function Summary({
  check,
  summary,
  onUpdateLinks,
}: CheckViewProps & { summary: NonNullable<Check['summary']> }) {
  const { t } = useTranslation();
  const heading = useFocusedHeading();
  const offer = summary.pictures ? onUpdateLinks : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h3 ref={heading} tabIndex={-1} className="mt-1 text-[17px] font-semibold outline-none">
        {t('findings.check.finished')}
      </h3>
      <ul className="mt-2 flex flex-col gap-1 text-[14px]">
        {OUTCOMES.filter((one) => summary.counts[one] > 0).map((one) => (
          <li key={one}>{t(`findings.check.count.${one}`, { count: summary.counts[one] })}</li>
        ))}
      </ul>
      {offer && <p className="text-ink-2 mt-3 text-[12px]">{t('findings.check.newPictures')}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {offer && (
          <PillButton
            tone="ember"
            onClick={() => {
              offer();
              check.stop();
            }}
          >
            {t('share.update')}
          </PillButton>
        )}
        <PillButton tone={offer ? 'soft' : 'ember'} onClick={check.stop}>
          {t('findings.check.backToList')}
        </PillButton>
      </div>
    </div>
  );
}
