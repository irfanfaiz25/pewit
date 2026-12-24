import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { errorMessageKey, type DataApi, type Space, type SpaceColor } from '@/lib/ipc/data';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { Workspace } from '@/features/todos/useWorkspace';
import { SpacePill } from './SpacePill';
import { useSpaceActions } from './useSpaceActions';

export const SPACE_COLORS: SpaceColor[] = [
  'sage',
  'butter',
  'lilac',
  'peach',
  'sky',
  'rose',
  'teal',
  'stone',
];

interface SpaceMenuProps {
  workspace: Workspace;
  api: DataApi;
  /** Keeps the button out of the tab order while its panel is hidden. */
  focusable?: boolean;
  /** Which edge of the button the menu lines up with: `start` when the button sits at the left of its panel. */
  align?: 'start' | 'end';
}

/** The space kept between the menu and the edge of the window (px). */
const EDGE = 8;

const SMALL_BUTTON =
  'text-ink-2 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md disabled:opacity-30';

const Dot = ({ color }: { color: SpaceColor }) => (
  <span
    aria-hidden="true"
    className="h-2.5 w-2.5 shrink-0 rounded-full"
    style={{ background: `var(--pill-${color}-fg)` }}
  />
);

/** The active Space as a pill; opens a menu to switch, create, rename, recolor, reorder and archive. */
export function SpaceMenu({ workspace, api, focusable = true, align = 'end' }: SpaceMenuProps) {
  const { t } = useTranslation();
  const actions = useSpaceActions(api);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [newName, setNewName] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { spaces, archivedSpaces, activeSpace } = workspace;
  const editing = spaces.find((space) => space.id === editingId) ?? null;

  const close = () => {
    setOpen(false);
    setEditingId(null);
    setNewName('');
    actions.clearError();
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
        setEditingId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  // A layer, because a click on the button does not focus it in WebKit: the key then starts at the
  // page and must still close this menu, not the panel behind it.
  useEscapeLayer(() => {
    close();
    root.current?.querySelector('button')?.focus();
  }, open);

  // In a narrow sticky panel the button is not far enough from the left edge for the menu: move it back inside.
  useLayoutEffect(() => {
    const element = menu.current;
    if (!open || !element || align !== 'end') return;
    element.style.right = '';
    const { left, width } = element.getBoundingClientRect();
    if (width > 0 && left < EDGE) element.style.right = `${left - EDGE}px`;
  }, [open, align]);

  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    const space = await actions.create(name);
    if (space) {
      workspace.selectSpace(space.id);
      close();
    }
  };

  return (
    <div ref={root} className="relative">
      <SpacePill
        space={activeSpace}
        expanded={open}
        tabIndex={focusable ? 0 : -1}
        onClick={() => (open ? close() : setOpen(true))}
      />
      {open && (
        <div
          ref={menu}
          role="group"
          aria-label={t('spaces.title')}
          className={`${align === 'start' ? 'left-0' : 'right-0'} bg-raised text-ink border-line absolute top-full z-30 mt-2 flex max-h-[300px] w-[260px] max-w-[calc(100vw-40px)] flex-col gap-1 overflow-y-auto rounded-xl border p-2 shadow-lg`}
        >
          <ul className="flex flex-col gap-0.5">
            {spaces.map((space, index) => (
              <li key={space.id}>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-current={space.id === activeSpace?.id ? 'true' : undefined}
                    onClick={() => {
                      workspace.selectSpace(space.id);
                      close();
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] ${
                      space.id === activeSpace?.id ? 'bg-sunken font-semibold' : 'hover:bg-sunken'
                    }`}
                  >
                    <Dot color={space.color} />
                    <span className="truncate">{space.name}</span>
                    {index < 9 && (
                      <kbd className="text-ink-3 ml-auto font-mono text-[10px]">⌘{index + 1}</kbd>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={editingId === space.id}
                    aria-label={t('spaces.edit', { name: space.name })}
                    title={t('spaces.editTip')}
                    onClick={() => setEditingId(editingId === space.id ? null : space.id)}
                    className={SMALL_BUTTON}
                  >
                    <Icon name="edit" size="sm" />
                  </button>
                </div>
                {editing?.id === space.id && (
                  <SpaceEditor
                    space={space}
                    spaces={spaces}
                    actions={actions}
                    onDone={() => setEditingId(null)}
                  />
                )}
              </li>
            ))}
          </ul>

          <div className="border-line mt-1 border-t pt-2">
            <input
              value={newName}
              maxLength={60}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void create();
                }
              }}
              aria-label={t('spaces.new')}
              placeholder={t('spaces.newPlaceholder')}
              className="bg-sunken text-ink placeholder:text-ink-3 h-8 w-full rounded-md px-2.5 text-[13px] outline-none"
            />
          </div>

          {archivedSpaces.length > 0 && (
            <div className="border-line mt-1 border-t pt-1">
              <button
                type="button"
                aria-expanded={showArchived}
                onClick={() => setShowArchived(!showArchived)}
                className="text-ink-2 w-full px-2 py-1 text-left text-[12px]"
              >
                {t('spaces.archived', { count: archivedSpaces.length })}
              </button>
              {showArchived &&
                archivedSpaces.map((space) => (
                  <div key={space.id} className="flex items-center gap-2 px-2 py-1 text-[13px]">
                    <Dot color={space.color} />
                    <span className="text-ink-2 min-w-0 flex-1 truncate">{space.name}</span>
                    <button
                      type="button"
                      aria-label={t('spaces.restore', { name: space.name })}
                      onClick={() => void actions.setArchived(space, false)}
                      className="text-clay-text shrink-0 text-[12px] font-semibold"
                    >
                      {t('spaces.restoreTip')}
                    </button>
                  </div>
                ))}
            </div>
          )}

          <p
            role={actions.error ? 'alert' : 'status'}
            className="text-warning min-h-4 px-1 font-mono text-[11px]"
          >
            {actions.error
              ? t(errorMessageKey(actions.error), { defaultValue: t('errors.unknown') })
              : ''}
          </p>
        </div>
      )}
    </div>
  );
}

interface SpaceEditorProps {
  space: Space;
  spaces: Space[];
  actions: ReturnType<typeof useSpaceActions>;
  onDone: () => void;
}

/** Rename, color, order and archive of one Space. */
function SpaceEditor({ space, spaces, actions, onDone }: SpaceEditorProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(space.name);
  const index = spaces.findIndex((item) => item.id === space.id);

  return (
    <div className="bg-sunken mt-1 mb-1 flex flex-col gap-2 rounded-lg p-2">
      <input
        value={name}
        maxLength={60}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => void actions.rename(space, name.trim() || space.name)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void actions.rename(space, name.trim()).then((ok) => ok && onDone());
          }
        }}
        aria-label={t('spaces.rename')}
        className="bg-raised text-ink h-8 rounded-md px-2.5 text-[13px] outline-none"
      />
      <div role="radiogroup" aria-label={t('spaces.color')} className="flex gap-1.5">
        {SPACE_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={space.color === color}
            aria-label={t(`spaces.colors.${color}`)}
            title={t(`spaces.colors.${color}`)}
            onClick={() => void actions.recolor(space, color)}
            className={`h-5 w-5 rounded-full border-2 ${
              space.color === color ? 'border-ink' : 'border-transparent'
            }`}
            style={{ background: `var(--pill-${color}-bg)` }}
          />
        ))}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={t('spaces.moveUp', { name: space.name })}
          disabled={index <= 0}
          onClick={() => void actions.move(space, -1, spaces)}
          className={SMALL_BUTTON}
        >
          ↑
        </button>
        <button
          type="button"
          aria-label={t('spaces.moveDown', { name: space.name })}
          disabled={index < 0 || index >= spaces.length - 1}
          onClick={() => void actions.move(space, 1, spaces)}
          className={SMALL_BUTTON}
        >
          ↓
        </button>
        <button
          type="button"
          aria-label={t('spaces.archive', { name: space.name })}
          disabled={spaces.length <= 1}
          onClick={() => void actions.setArchived(space, true).then((ok) => ok && onDone())}
          className="text-ink-2 hover:text-ink ml-auto text-[12px] disabled:opacity-30"
        >
          {t('spaces.archiveTip')}
        </button>
      </div>
    </div>
  );
}
