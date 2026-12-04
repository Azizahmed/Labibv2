import { useRef, type PointerEvent } from 'react';
import { cn } from '../ui';

/**
 * LABIB: the edge as a logical side, so the handle follows the window's direction: `start` is the pane's left edge
 * left to right and its right edge right to left (the side panel's inner edge either way), `end` the other one. A
 * drag toward the pane's outside grows it, whichever way that is on screen.
 */
export type HandleSide = 'start' | 'end';

/** The pane's width after a drag of `dx` pixels (screen x), its handle on `side`, the window `rtl` or not. */
export function draggedWidth(side: HandleSide, rtl: boolean, w: number, dx: number): number {
  // the handle on the pane's physical right grows it to the right
  const onRight = (side === 'end') !== rtl;
  return onRight ? w + dx : w - dx;
}

/** Vertical drag handle. `side` = which edge of the resized pane it sits on. */
export function ResizeHandle({ width, onWidth, min, max, side, onReset, label = 'Resize' }: {
  width: number; onWidth: (w: number) => void; min: number; max: number; side: HandleSide; onReset?: () => void;
  /** what it resizes, for screen readers ("Resize sidebar") */
  label?: string;
}) {
  const start = useRef<{ x: number; w: number; rtl: boolean } | null>(null);
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    // LABIB: the direction the handle sits in, read once a drag starts
    start.current = { x: e.clientX, w: width, rtl: getComputedStyle(e.currentTarget).direction === 'rtl' };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    const next = draggedWidth(side, start.current.rtl, start.current.w, dx);
    onWidth(Math.min(max, Math.max(min, next)));
  };
  const onUp = () => { start.current = null; };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      // the system took the pointer (a gesture, a window switch): end the drag, or the next hover would resize
      onPointerCancel={onUp}
      onLostPointerCapture={onUp}
      onDoubleClick={onReset}
      className={cn('no-drag group absolute top-0 bottom-0 z-10 w-2 cursor-col-resize', side === 'end' ? '-end-1' : '-start-1')} // LABIB: logical
    >
      {/* the hover line: the app's ink, a step stronger than a hairline (it was an indigo no other control used) */}
      <div className="mx-auto h-full w-px bg-transparent group-hover:bg-[color-mix(in_srgb,var(--ab-fg)_20%,transparent)] group-active:bg-[color-mix(in_srgb,var(--ab-fg)_32%,transparent)]" />
    </div>
  );
}
