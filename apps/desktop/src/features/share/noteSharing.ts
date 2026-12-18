import type { Share } from '@/lib/ipc/share';
import type { SharesControl } from './useShares';

/** What a note row needs to offer sharing: its link, if any, and what each menu item does. */
export interface NoteSharing {
  share: Share | undefined;
  onCreate: () => void;
  onCopy: () => void;
  onCopyText: () => void;
  onUpdate: () => void;
  onExtend: () => void;
  onRemove: () => void;
}

/** The sharing of one note, or undefined when sharing is turned off (the row then shows nothing of it). */
export function noteSharing(
  shares: SharesControl | undefined,
  noteId: string,
  onCreate: () => void,
  onExtend: () => void,
): NoteSharing | undefined {
  if (!shares?.enabled) return undefined;
  const share = shares.forItem('note', noteId);
  return {
    share,
    onCreate,
    onCopy: () => share && void shares.copy(share),
    onCopyText: () => share && void shares.copyText(share),
    onUpdate: () => share && void shares.update(share),
    onExtend,
    onRemove: () => share && void shares.revoke(share),
  };
}
