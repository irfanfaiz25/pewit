import { ChooseArea } from '@/features/findings/recording/ChooseArea';
import { RecordBar } from '@/features/findings/recording/RecordBar';
import { TakingHint } from '@/features/findings/recording/TakingHint';
import { tauriChooseAreaApi, tauriRecordingNowApi, tauriTakingApi } from '@/lib/ipc/record';

/** The windows of a recording (`?w=record&view=choose|bar|taking`, D-214, D-215): the area on a display, the bar beside it, and the hint about the keys. */
export function RecordWindow({ view }: { view: string | null }) {
  if (view === 'taking') return <TakingHint api={tauriTakingApi} />;
  return view === 'bar' ? (
    <RecordBar api={tauriRecordingNowApi} />
  ) : (
    <ChooseArea api={tauriChooseAreaApi} />
  );
}
