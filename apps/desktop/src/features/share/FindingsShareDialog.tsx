import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import type { UiError } from '@/lib/ipc/data';
import {
  SHARE_EXPIRIES,
  type FindingsKind,
  type FindingsOffer,
  type Share,
  type ShareProgress,
} from '@/lib/ipc/share';
import { hasSeenExplainer, markExplainerSeen } from './explainer';
import { shareErrorKey } from './shareErrors';
import { PRIMARY, SECONDARY, ShareExplainer, ShareFrame, ShareMade } from './ShareFrame';
import { endDate } from './shareTime';
import type { SharesControl } from './useShares';

const SharePreview = lazy(() =>
  import('./SharePreview').then((module) => ({ default: module.SharePreview })),
);

const UNTIL_DONE = 'done';
const LASTS = [UNTIL_DONE, ...SHARE_EXPIRIES.map(String)];

interface FindingsShareDialogProps {
  kind: FindingsKind;
  itemId: string;
  /** The project or the Space. */
  title: string;
  shares: SharesControl;
  onClose: () => void;
}

/**
 * Makes a link of findings (D-157): how long it works, whether developers can mark a finding as fixed and write about it, and in plain words
 * what they will see. Why it cannot be made is said before anything is sent. Closing it while pictures are on their way does
 * not stop them.
 */
export function FindingsShareDialog({
  kind,
  itemId,
  title,
  shares,
  onClose,
}: FindingsShareDialogProps) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<'explain' | 'choose' | 'done'>(() =>
    hasSeenExplainer() ? 'choose' : 'explain',
  );
  const [offer, setOffer] = useState<FindingsOffer | null>(null);
  const [lasts, setLasts] = useState(UNTIL_DONE);
  const [answers, setAnswers] = useState(true);
  const [writing, setWriting] = useState(true);
  const [creating, setCreating] = useState(false);
  const [progress, setProgress] = useState<ShareProgress | null>(null);
  const [made, setMade] = useState<{ share: Share; copied: boolean } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ text: string } | { error: UiError } | null>(null);
  const { error, clearError, findingsOffer } = shares;

  useEffect(() => clearError(), [clearError]);
  useEffect(() => {
    let live = true;
    void findingsOffer(kind, itemId).then((found) => live && setOffer(found));
    return () => {
      live = false;
    };
  }, [findingsOffer, itemId, kind]);

  const openPreview = async () => {
    setPreview(null);
    setPreviewing(true);
    setPreview(await shares.preview(kind, itemId));
  };

  const create = async () => {
    setCreating(true);
    setProgress(null);
    const days = lasts === UNTIL_DONE ? null : Number(lasts);
    const ask = { days, answers, writing: answers && writing };
    const result = await shares.createFindings(kind, itemId, ask, setProgress);
    setCreating(false);
    if (result) {
      setMade(result);
      setStep('done');
    }
  };

  const problem = offer?.problem ?? null;
  const ready = offer !== null && problem === null;
  const sending = creating && progress !== null && progress.total > 0;

  return (
    <ShareFrame
      title={step === 'explain' ? t('share.explainer.title') : t('share.dialog.title', { title })}
      step={step}
      onClose={onClose}
      over={
        previewing && (
          <Suspense fallback={null}>
            <SharePreview
              text={preview && 'text' in preview ? preview.text : null}
              error={preview && 'error' in preview ? preview.error : null}
              onClose={() => setPreviewing(false)}
            />
          </Suspense>
        )
      }
    >
      {step === 'explain' && (
        <ShareExplainer
          onCancel={onClose}
          onContinue={() => {
            markExplainerSeen();
            setStep('choose');
          }}
        />
      )}
      {step === 'choose' && (
        <>
          {ready && (
            <p className="text-[13px]">
              {t('share.findings.count', { count: offer.findings })}
              {offer.pictures > 0 && `, ${t('share.findings.pictures', { count: offer.pictures })}`}
              {offer.recordings > 0 &&
                `, ${t('share.findings.recordings', { count: offer.recordings })}`}
            </p>
          )}
          {problem && (
            <p role="alert" className="text-warning text-[12px]">
              {t(`share.findings.problem.${problem}`)}
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-ink-2 text-[12px]">{t('share.findings.lasts')}</span>
            <SegmentedControl
              label={t('share.findings.lasts')}
              options={LASTS}
              value={lasts}
              onChange={setLasts}
              renderOption={(value) =>
                value === UNTIL_DONE
                  ? t('share.findings.untilDone')
                  : t('share.dialog.day', { count: Number(value) })
              }
              fill
            />
            {lasts === UNTIL_DONE && (
              <p className="text-ink-2 text-[12px]">{t('share.findings.untilDoneHint')}</p>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] font-medium">{t('share.findings.answers')}</span>
            <Switch label={t('share.findings.answers')} checked={answers} onChange={setAnswers} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className={`text-[12px] font-medium ${answers ? '' : 'text-ink-2'}`}>
              {t('share.findings.writing')}
            </span>
            <Switch
              label={t('share.findings.writing')}
              checked={answers && writing}
              disabled={!answers}
              onChange={setWriting}
            />
          </div>
          <div className="text-ink-2 flex flex-col gap-1 text-[12px]">
            <p>{t(offer?.places ? 'share.findings.visiblePlaces' : 'share.findings.visible')}</p>
            {offer !== null && offer.pictures > 0 && <p>{t('share.findings.covered')}</p>}
            {offer !== null && offer.recordings > 0 && (
              <p className="text-ink">{t('share.findings.recorded')}</p>
            )}
            <p>{t('share.findings.who')}</p>
          </div>
          {error && (
            <p role="alert" className="text-warning text-[12px]">
              {t(shareErrorKey(error), { defaultValue: t('errors.unknown') })}
            </p>
          )}
          {sending && (
            <p role="status" className="text-ink-2 text-[12px] tabular-nums">
              {t('share.findings.sending', { ...progress })}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void openPreview()}
              disabled={!ready || creating}
              className={`${SECONDARY} mr-auto`}
            >
              {t('share.preview.open')}
            </button>
            <button type="button" onClick={onClose} className={SECONDARY}>
              {t('share.dialog.cancel')}
            </button>
            <button
              type="button"
              data-autofocus
              disabled={!ready || creating}
              onClick={() => void create()}
              className={PRIMARY}
            >
              {creating
                ? t('share.dialog.creating')
                : error?.code === 'offline'
                  ? t('share.needsInternet')
                  : t('share.dialog.create')}
            </button>
          </div>
        </>
      )}
      {step === 'done' && made && (
        <ShareMade
          share={made.share}
          shares={shares}
          said={t(made.copied ? 'share.dialog.created' : 'share.dialog.copyFailed')}
          ends={
            made.share.untilDone
              ? t('share.findings.endsWhenDone')
              : t('share.dialog.ends', { date: endDate(made.share.expiresAt, i18n.language) })
          }
          onClose={onClose}
        />
      )}
    </ShareFrame>
  );
}
