import { useTranslation } from 'react-i18next';
import { usePanelSize } from '@/features/panel/panelSize';
import type { Space } from '@/lib/ipc/data';

interface SpacePillProps {
  space: Space | null;
  /** When given, the pill is a button that opens the Space menu. */
  onClick?: () => void;
  expanded?: boolean;
  tabIndex?: number;
}

/** The active Space as a colored pill (colors come from DESIGN.md through CSS variables). */
export function SpacePill({ space, onClick, expanded, tabIndex }: SpacePillProps) {
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  if (!space) return null;
  const style = {
    background: `var(--pill-${space.color}-bg)`,
    color: `var(--pill-${space.color}-fg)`,
  };
  const className = `${narrow ? 'max-w-[84px]' : 'max-w-[140px]'} truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold`;
  if (!onClick) {
    return (
      <span style={style} className={className}>
        {space.name}
      </span>
    );
  }
  return (
    <button
      type="button"
      tabIndex={tabIndex}
      onClick={onClick}
      aria-haspopup="true"
      aria-expanded={expanded ?? false}
      aria-label={t('spaces.menu', { name: space.name })}
      title={t('spaces.menu', { name: space.name })}
      style={style}
      className={className}
    >
      {space.name}
    </button>
  );
}
