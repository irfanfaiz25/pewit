import { useTranslation } from 'react-i18next';
import { tauriNotchApi } from '@/lib/ipc/notch';
import { useNotch } from './useNotch';

const TABS = ['todos', 'notes', 'docs'] as const;

/**
 * The notch panel (Phase 1 spike): shape, peek strip and the expanded sheet with sample content.
 * The native window is resized by Rust; this component only animates what is inside it.
 */
export function NotchPanel() {
  const { t } = useTranslation();
  const notch = useNotch(tauriNotchApi);
  const { layout, visual } = notch;

  if (!layout) return null;

  const expanded = visual === 'expanded';
  const peek = visual === 'peek';
  const showEars = visual !== 'collapsed';
  const frame = layout[visual];
  // Collapsed is exactly the notch; the other frames include the ears on both sides.
  const bodyWidth = showEars ? frame.width - 2 * layout.ear : frame.width;
  const bottomRadius = expanded ? 22 : peek ? 16 : 14;
  const earBackground = (side: 'left' | 'right') =>
    `radial-gradient(circle at ${side === 'left' ? '0' : '100%'} 100%, transparent ${layout.ear}px, var(--bg-notch) ${layout.ear + 0.5}px)`;
  const earStyle = (side: 'left' | 'right') => ({
    [side]: -layout.ear,
    width: layout.ear,
    height: layout.ear,
    background: earBackground(side),
    opacity: showEars ? 1 : 0,
    transition: 'opacity var(--motion-fast)',
  });

  return (
    <div className="fixed inset-0 flex items-start justify-center">
      <div
        style={{
          width: bodyWidth,
          height: frame.height,
          transition: 'width var(--motion-base), height var(--motion-base)',
        }}
        className="relative"
      >
        {/* Concave top corners: the black body flows into the menu bar instead of ending in a hard edge. */}
        <span aria-hidden="true" className="absolute top-0" style={earStyle('left')} />
        <span aria-hidden="true" className="absolute top-0" style={earStyle('right')} />
        <div
          style={{
            borderBottomLeftRadius: bottomRadius,
            borderBottomRightRadius: bottomRadius,
            transition: 'border-radius var(--motion-base)',
          }}
          className="bg-notch text-ink relative h-full w-full overflow-hidden"
        >
          {!expanded && (
            <button
              type="button"
              aria-label={t('notch.open')}
              onClick={notch.expand}
              className="absolute inset-0 z-10 cursor-default"
            />
          )}
          {peek && (
            <div
              className="grid h-full items-center px-5 text-[12px]"
              style={{ gridTemplateColumns: `1fr ${layout.collapsed.width}px 1fr` }}
            >
              <span className="font-medium text-white/90">
                {t('notch.peekCount', { count: 3 })}
              </span>
              <span />
              <span className="text-clay-text flex items-center justify-end gap-1.5 font-mono">
                <span className="bg-clay h-1.5 w-1.5 rounded-full" />
                {t('notch.peekNext')}
              </span>
            </div>
          )}

          <div
            aria-hidden={!expanded}
            style={{
              opacity: expanded ? 1 : 0,
              transition: `opacity var(--motion-fast) ${expanded ? '120ms' : '0ms'}`,
              visibility: expanded ? 'visible' : 'hidden',
            }}
            className="flex h-full flex-col"
          >
            <div
              className="grid shrink-0 items-center px-5 text-white"
              style={{
                height: layout.collapsed.height + 2,
                gridTemplateColumns: `1fr ${layout.collapsed.width}px 1fr`,
              }}
            >
              <div className="flex gap-4 text-[13px]">
                {TABS.map((tab, index) => (
                  <button
                    key={tab}
                    type="button"
                    tabIndex={expanded ? 0 : -1}
                    className={`leading-[26px] ${
                      index === 0 ? 'border-clay border-b-2 font-semibold' : 'text-white/55'
                    }`}
                  >
                    {t(`notch.tabs.${tab}`)}
                  </button>
                ))}
              </div>
              <span />
              <div className="flex items-center justify-end">
                <span
                  style={{ background: 'var(--pill-sage-bg)', color: 'var(--pill-sage-fg)' }}
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                >
                  {t('pill.sage')}
                </span>
              </div>
            </div>

            <div className="bg-paper flex flex-1 flex-col px-5 pt-4 pb-4">
              <div className="flex items-end justify-between">
                <h2 className="font-serif text-[28px] leading-8 italic">
                  {t('foundation.sampleTitle')}
                </h2>
                <span className="text-ink-2 pb-1 font-mono text-[11px]">
                  {t('notch.leftCount', { count: 3 })}
                </span>
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                <li className="bg-raised border-clay flex h-12 items-center gap-3 rounded-lg border px-3">
                  <span className="border-ink-2 h-[18px] w-[18px] rounded-sm border-[1.5px]" />
                  <span className="flex-1 truncate text-[14px] font-medium">
                    {t('foundation.sampleTodo')}
                  </span>
                  <span className="bg-clay-soft text-clay-text rounded-full px-2.5 py-0.5 font-mono text-[11px]">
                    {t('foundation.sampleDue')}
                  </span>
                </li>
                <li className="bg-card border-line flex h-12 items-center gap-3 rounded-lg border px-3">
                  <span className="border-ink-2 h-[18px] w-[18px] rounded-sm border-[1.5px]" />
                  <span className="flex-1 truncate text-[14px]">{t('notch.todoTwo')}</span>
                  <span
                    style={{ background: 'var(--pill-lilac-bg)', color: 'var(--pill-lilac-fg)' }}
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    {t('pill.lilac')}
                  </span>
                </li>
                <li className="bg-card border-line-subtle flex h-12 items-center gap-3 rounded-lg border px-3">
                  <span className="bg-clay border-clay h-[18px] w-[18px] rounded-sm border-[1.5px]" />
                  <span className="text-ink-3 flex-1 truncate text-[14px] line-through">
                    {t('notch.todoDone')}
                  </span>
                </li>
              </ul>

              <div className="bg-raised border-line mt-auto flex h-11 items-center gap-2 rounded-lg border px-4">
                <span className="text-clay-text text-[18px] leading-none">+</span>
                <span className="text-ink-2 flex-1 text-[14px]">{t('notch.inputPlaceholder')}</span>
                <kbd className="bg-sunken text-ink-2 rounded px-1.5 font-mono text-[11px]">Esc</kbd>
              </div>
              <p className="text-ink-3 mt-2 text-right font-mono text-[10px]">
                {notch.lastResizeMs === null ? '' : t('notch.resizeMs', { ms: notch.lastResizeMs })}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
