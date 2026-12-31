import { ChooseArea } from '@/features/findings/recording/ChooseArea';
import { RecordBar } from '@/features/findings/recording/RecordBar';
import { tauriChooseAreaApi, tauriRecordingNowApi } from '@/lib/ipc/record';

/** The windows of a recording (`?w=record&view=choose|bar`, D-214): the area on a display, and the bar beside it. */
export function RecordWindow({ view }: { view: string | null }) {
  return view === 'bar' ? (
    <RecordBar api={tauriRecordingNowApi} />
  ) : (
    <ChooseArea api={tauriChooseAreaApi} />
  );
}
