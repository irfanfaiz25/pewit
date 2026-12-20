import { useState } from 'react';
import { tauriUsageApi, type UsageApi } from '@/lib/ipc/usage';
import { CodeView, type CodeViewKind } from './CodeView';
import { useUsage } from './useUsage';

interface CodeTabProps {
  api?: UsageApi;
  onOpenSettings: () => void;
  focusable: boolean;
}

/** The Code tab with its own data: reads only while it is on screen and the panel is open. */
export function CodeTab({ api = tauriUsageApi, onOpenSettings, focusable }: CodeTabProps) {
  const [view, setView] = useState<CodeViewKind>('sessions');
  const usage = useUsage(api, { active: focusable, range: view === 'projects' ? 'week' : 'today' });
  return (
    <CodeView
      usage={usage}
      view={view}
      onView={setView}
      onOpenSettings={onOpenSettings}
      focusable={focusable}
    />
  );
}
