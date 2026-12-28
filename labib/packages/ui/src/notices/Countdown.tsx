/**
 * The countdown under an outward action's notice: a bar that empties and the seconds left. The bar holds to the
 * line's start edge (`start-0`), so in Arabic it stands on the right and shrinks toward it, reading right to left like
 * the words above it. Screen readers get it as a progress bar of the seconds left; the number beside it is for the eye.
 */
import { useEffect, useState } from 'react';
import { t } from '@appubot/chat-core';
import { secondsLeft } from './outward';

const TICK_MS = 200;

export function Countdown({ endsAt, totalMs, now = Date.now }: { endsAt: number; totalMs: number; now?: () => number }) {
  const [at, setAt] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setAt(now()), TICK_MS);
    return () => clearInterval(timer);
  }, [now]);
  const left = Math.max(0, endsAt - at);
  const share = totalMs > 0 ? Math.min(1, left / totalMs) : 0;
  const n = secondsLeft(endsAt, at);
  // the window's Tailwind doesn't read this package, so what the bar needs to show at all is set here
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return (
    <div data-slot="toast-countdown" className="mt-2 flex items-center gap-2">
      <div
        role="progressbar" aria-label={t('labib.outward.leftLong', { n })}
        aria-valuemin={0} aria-valuemax={Math.ceil(totalMs / 1000)} aria-valuenow={n}
        className="relative h-1 min-w-0 flex-1 overflow-hidden rounded-full"
        style={{ backgroundColor: 'color-mix(in srgb, currentColor 12%, transparent)', color: '#868593' }}
      >
        <div
          className="absolute inset-y-0 rounded-full"
          style={{ insetInlineStart: 0, width: `${share * 100}%`, backgroundColor: 'var(--ab-accent)', transition: still ? 'none' : `width ${TICK_MS}ms linear` }}
        />
      </div>
      <span aria-hidden className="shrink-0 text-[12px] font-semibold tabular-nums text-[#868593]" style={{ textAlign: 'end', whiteSpace: 'nowrap', minWidth: '2.25rem' }}>{t('labib.outward.left', { n })}</span>
    </div>
  );
}
