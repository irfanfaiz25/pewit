/** The least height the fading part is drawn at: a panel this low is black. */
const LEAST = 1;
/** The height the fade is painted at; it is scaled to the panel, so a new height repaints nothing. */
const PAINTED = 500;
/** Where in it the foot begins (`.glass-fade`); below that it stays the same, for a move that goes a little too far. */
const FOOT = 0.96;

/**
 * The ground of the open panel on glass (D-167): black down to `top`, then fading to the foot, where some black stays
 * so text can be read over anything. The blur behind it is native.
 */
export function GlassGround({
  top,
  height,
  transition,
}: {
  top: number;
  height: number;
  transition: string;
}) {
  return (
    <div aria-hidden="true" data-testid="glass-ground" className="absolute inset-0">
      {/* One pixel into the fade, whose first pixels are black: no seam between the two. */}
      <span className="bg-notch absolute inset-x-0 top-0" style={{ height: top + 1 }} />
      <span
        className="glass-fade absolute inset-x-0"
        style={{
          top,
          height: PAINTED,
          transform: `scaleY(${Math.max(LEAST, height - top) / (PAINTED * FOOT)})`,
          transition,
        }}
      />
    </div>
  );
}
