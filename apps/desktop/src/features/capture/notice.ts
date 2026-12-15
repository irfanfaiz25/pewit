import type { TFunction } from 'i18next';
import type { CaptureOutcome } from '@/lib/ipc/capture';

/** Only plain web links offer "Open link" (the native side checks again). */
export const isWebLink = (value: string) => /^https?:\/\/\S+$/i.test(value);

/** What a small notice says after a scan: a title and the first words of what was copied. */
export interface CopyNotice {
  title: string;
  detail: string;
}

/** The first line of a text, cut so that it fits a notice (the native side cuts again). */
function firstWords(text: string): string {
  const line = text.split(/\r?\n/).find((part) => part.trim() !== '') ?? '';
  return line.trim().slice(0, 120);
}

/**
 * The notice for a scan that only copied something, or `null` when the person has something to do
 * in the panel: nothing was copied (auto-copy is off, or nothing was found), or a web link was
 * read and the panel offers to open it. Errors are not outcomes, so they never come here.
 */
export function copyNotice(outcome: CaptureOutcome, t: TFunction): CopyNotice | null {
  if (outcome.copied !== 'text' && outcome.copied !== 'code') return null;
  if (outcome.codes.some((code) => isWebLink(code.payload))) return null;
  const copied = outcome.text || outcome.codes[0]?.payload || '';
  return { title: t(`capture.copied.${outcome.copied}`), detail: firstWords(copied) };
}
