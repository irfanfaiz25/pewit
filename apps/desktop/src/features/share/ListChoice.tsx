import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import type { ListOffer } from '@/lib/ipc/share';

interface ListChoiceProps {
  offer: ListOffer;
  chosen: ReadonlySet<string>;
  onChange: (next: ReadonlySet<string>) => void;
}

/** The todos chosen for a list, in the order the Space shows them: what the page will show, in that order. */
export function chosenInOrder(offer: ListOffer, chosen: ReadonlySet<string>): string[] {
  return offer.todos.map((todo) => todo.todoId).filter((id) => chosen.has(id));
}

/**
 * Which open todos of a Space go into a list link (13E): all of them to start with, any can be left out. Says what
 * is sent (titles and due dates) and what is not (notes and steps), and why "Create link" waits.
 */
export function ListChoice({ offer, chosen, onChange }: ListChoiceProps) {
  const { t } = useTranslation();
  if (offer.todos.length === 0) {
    return (
      <p role="status" className="text-ink-2 text-[12px]">
        {t('share.list.none')}
      </p>
    );
  }
  const count = chosenInOrder(offer, chosen).length;
  const all = count === offer.todos.length;
  const over = count > offer.maxItems;
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-ink-2 mb-1 text-[12px]">{t('share.list.title')}</legend>
      <div className="flex items-center gap-2">
        <Checkbox
          label={t('share.list.all')}
          checked={all}
          onChange={(on) => onChange(new Set(on ? offer.todos.map((todo) => todo.todoId) : []))}
        />
        <span className="text-[12px] font-medium">{t('share.list.all')}</span>
      </div>
      <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
        {offer.todos.map((todo) => (
          <li key={todo.todoId} className="flex items-center gap-2">
            <Checkbox
              label={todo.title}
              checked={chosen.has(todo.todoId)}
              onChange={(on) => {
                const next = new Set(chosen);
                if (on) next.add(todo.todoId);
                else next.delete(todo.todoId);
                onChange(next);
              }}
            />
            <span className="min-w-0 flex-1 truncate text-[12px]">{todo.title}</span>
            {todo.dueDate && (
              <span className="text-ink-2 shrink-0 font-mono text-[11px]">
                {todo.dueTime ? `${todo.dueDate} ${todo.dueTime}` : todo.dueDate}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p
        role={count === 0 || over ? 'alert' : 'status'}
        className={`font-mono text-[11px] ${count === 0 || over ? 'text-warning' : 'text-ink-2'}`}
      >
        {count === 0
          ? t('share.list.empty')
          : over
            ? t('share.list.tooMany', { max: offer.maxItems })
            : t('share.list.count', { count, total: offer.todos.length })}
      </p>
      <p className="text-ink-2 text-[12px]">{t('share.list.privacy')}</p>
    </fieldset>
  );
}

/** Whether a list can be made from what is chosen: at least one todo, and not more than a list holds. */
export function canShareList(offer: ListOffer | null, chosen: ReadonlySet<string>): boolean {
  if (offer === null) return false;
  const count = chosenInOrder(offer, chosen).length;
  return count > 0 && count <= offer.maxItems;
}
