import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import type { DocExport } from './useDocExport';

interface ExportMenuProps {
  exporter: DocExport;
  disabled?: boolean;
}

const ITEMS = ['saveMarkdown', 'copyMarkdown', 'copyRichText', 'openReader'] as const;

/** The ways to take a doc out of Pewit, as one menu. */
export function ExportMenu({ exporter, disabled = false }: ExportMenuProps) {
  const { t } = useTranslation();
  return (
    <DropdownMenu
      label={t('export.menu')}
      disabled={disabled}
      items={ITEMS.map((item) => ({
        key: item,
        label: t(`export.${item}`),
        onSelect: () => void exporter[item](),
      }))}
    >
      {t('export.menu')}
    </DropdownMenu>
  );
}
