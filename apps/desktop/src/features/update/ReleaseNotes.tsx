import { useTranslation } from 'react-i18next';
import { parseReleaseNotes } from './notes';

interface ReleaseNotesProps {
  notes: string | null;
  /** On the notch's black, or on a page of the app's theme. */
  tone: 'dark' | 'page';
}

/** What is new, one line per change with its group. Notes in another form are shown as they are. */
export function ReleaseNotes({ notes, tone }: ReleaseNotesProps) {
  const { t } = useTranslation();
  const changes = parseReleaseNotes(notes);
  const dark = tone === 'dark';
  const soft = dark ? 'text-white/60' : 'text-ink-2';

  if (changes.length === 0) {
    return (
      <p className={`text-[12px] break-words whitespace-pre-wrap select-text ${soft}`}>
        {notes?.trim() || t('update.noNotes')}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {changes.map((change, index) => (
        <li
          key={index}
          className={`flex gap-2.5 rounded-xl px-3 py-2 text-[12px] ${dark ? 'bg-white/[0.06]' : 'bg-raised'}`}
        >
          <span className="update-tag" data-kind={change.kind} data-tone={tone}>
            {t(`update.kind.${change.kind}`)}
          </span>
          <span className="min-w-0 break-words select-text">
            {change.title && (
              <span className={`block font-semibold ${dark ? 'text-white/95' : 'text-ink'}`}>
                {change.title}
              </span>
            )}
            <span className={`line-clamp-3 ${soft}`}>{change.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
