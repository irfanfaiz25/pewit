/** Three bars that rise and fall while something runs (an agent, music). Decorative: the words beside it say it. */
export function WorkBars({ still, height = 14 }: { still: boolean; height?: number }) {
  return (
    <span
      aria-hidden="true"
      className="work-bars"
      data-still={still ? 'true' : undefined}
      style={{ height }}
    >
      <i />
      <i />
      <i />
    </span>
  );
}
