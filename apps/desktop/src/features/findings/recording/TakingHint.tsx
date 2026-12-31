import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyHint } from '@/components/ui/KeyHint';
import type { Taking, TakingApi } from '@/lib/ipc/record';

const KEYS = [
  { key: '1', taking: 'picture' },
  { key: '2', taking: 'recording' },
] as const satisfies readonly { key: string; taking: Taking }[];

/**
 * Low on the screen while the person chooses a part of it (D-215): which key takes a picture and which a recording. Only to
 * look at: clicks go through it, and the keys are taken in Rust (`native/taking.rs`), which has its size too.
 */
export function TakingHint({ api }: { api: TakingApi }) {
  const { t } = useTranslation();
  const [now, setNow] = useState<Taking | null>(null);

  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    void (async () => {
      // Listening first, so that a key pressed meanwhile is not missed.
      const stop = await api.onChanged((taking) => !gone && setNow(taking));
      if (gone) return stop();
      off = stop;
      const taking = await api.now();
      if (!gone) setNow(taking);
    })().catch(() => undefined);
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);

  if (now === null) return null;
  return (
    <main className="taking-hint" aria-label={t('findings.taking.label')}>
      {KEYS.map(({ key, taking }) => (
        <span key={key} aria-current={taking === now ? 'true' : undefined}>
          <KeyHint>{key}</KeyHint>
          {t(`findings.taking.${taking}`)}
        </span>
      ))}
    </main>
  );
}
