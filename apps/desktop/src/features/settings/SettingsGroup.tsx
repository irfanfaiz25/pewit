import { useId, type ReactNode } from 'react';

/** A few settings of a section that belong together, under a small heading (D-153). */
export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="border-line flex flex-col gap-4 border-t pt-5 first:border-t-0 first:pt-0"
    >
      <h3 id={id} className="text-ink-2 font-mono text-[11px] tracking-widest uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}
