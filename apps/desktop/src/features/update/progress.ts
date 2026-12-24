import type { UpdatePhase } from '@/lib/ipc/updater';

/** A download or an install is under way. */
export const isInstalling = (phase: UpdatePhase) =>
  phase.kind === 'downloading' || phase.kind === 'installing';

export const percentOf = (phase: UpdatePhase) =>
  phase.kind === 'downloading' ? phase.percent : phase.kind === 'installing' ? 100 : null;
