import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CaptureController } from './useCapture';

import { isWebLink } from './notice';

interface CaptureCardProps {
  capture: CaptureController;
  /** Saves text as a note in the active Space; resolves true when it was saved. Absent: no button. */
  onSaveNote?: (text: string) => Promise<boolean>;
  /** Turns the recognized text into tasks (a preview in the Todos tab first). */
  onMakeTasks?: (text: string) => void;
}

/** Result of a screen capture: what was read, what was copied, and the next actions. */
export function CaptureCard({ capture, onSaveNote, onMakeTasks }: CaptureCardProps) {
  const { t } = useTranslation();
  const { state } = capture;
  const [note, setNote] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const saveNote = async (text: string) => {
    if (!onSaveNote || note === 'saving' || note === 'saved') return;
    setNote('saving');
    setNote((await onSaveNote(text)) ? 'saved' : 'failed');
  };

  if (state.status === 'error') {
    return (
      <div role="alert" className="flex flex-1 flex-col gap-3">
        <p className="text-warning text-[14px]">{t(`capture.errors.${state.code}`)}</p>
        {state.code === 'permission_denied' && import.meta.env.DEV && (
          <p className="text-ink-2 text-[12px] leading-5">{t('capture.devHint')}</p>
        )}
        <div className="flex gap-2">
          {state.code === 'permission_denied' && (
            <button
              type="button"
              onClick={capture.openSettings}
              className="bg-clay text-on-clay h-8 rounded-md px-3 text-[12px] font-semibold"
            >
              {t('capture.openSettings')}
            </button>
          )}
          {state.code !== 'unsafe_link' && state.code !== 'open_failed' && (
            <button
              type="button"
              onClick={() => void capture.start()}
              className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px]"
            >
              {t('capture.tryAgain')}
            </button>
          )}
          <button
            type="button"
            onClick={capture.dismiss}
            className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px]"
          >
            {t('capture.dismiss')}
          </button>
        </div>
      </div>
    );
  }

  if (state.status !== 'done') return null;
  const { outcome } = state;
  const copyable = outcome.text || outcome.codes[0]?.payload || '';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-[22px] leading-7 italic">
          {t(`capture.copied.${outcome.copied}`)}
        </h2>
        <span className="text-ink-3 font-mono text-[10px]">
          {t('capture.recognizedIn', { ms: outcome.recognizeMs })}
        </span>
      </div>

      {outcome.text ? (
        <pre className="bg-raised border-line text-ink-2 max-h-[150px] min-h-0 overflow-auto rounded-lg border p-3 font-mono text-[12px] leading-5 whitespace-pre-wrap select-text">
          {outcome.text}
        </pre>
      ) : null}

      {outcome.codes.map((code) => (
        <div key={code.payload} className="bg-clay-soft flex items-center gap-3 rounded-lg p-3">
          <div className="min-w-0 flex-1">
            <div className="text-ink-2 text-[11px]">{t('capture.codeFound')}</div>
            <div className="text-clay-text truncate font-mono text-[12px] select-text">
              {code.payload}
            </div>
          </div>
          {isWebLink(code.payload) && (
            <button
              type="button"
              onClick={() => capture.openLink(code.payload)}
              className="bg-clay text-on-clay h-8 shrink-0 rounded-md px-3 text-[12px] font-semibold"
            >
              {t('capture.openLink')}
            </button>
          )}
        </div>
      ))}

      {!outcome.text && outcome.codes.length === 0 ? (
        <p className="text-ink-2 text-[14px]">{t('capture.nothingFound')}</p>
      ) : null}

      <p role="status" className="text-ink-2 min-h-4 text-[12px]">
        {note === 'saved'
          ? t('capture.savedNote')
          : note === 'failed'
            ? t('capture.saveNoteFailed')
            : ''}
      </p>

      <div className="mt-auto flex flex-wrap gap-2">
        {copyable && onSaveNote && (
          <button
            type="button"
            disabled={note === 'saving' || note === 'saved'}
            onClick={() => void saveNote(copyable)}
            className="bg-clay text-on-clay h-8 rounded-md px-3 text-[12px] font-semibold disabled:opacity-60"
          >
            {t('capture.saveNote')}
          </button>
        )}
        {outcome.text && onMakeTasks && (
          <button
            type="button"
            onClick={() => onMakeTasks(outcome.text)}
            className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px]"
          >
            {t('capture.makeTasks')}
          </button>
        )}
        {copyable && (
          <button
            type="button"
            onClick={() => capture.copy(copyable)}
            className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px]"
          >
            {t('capture.copyAgain')}
          </button>
        )}
        <button
          type="button"
          onClick={capture.dismiss}
          className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px]"
        >
          {t('capture.dismiss')}
        </button>
      </div>
    </div>
  );
}
