import { useEffect, useRef } from 'react';
import { startVisibleInterval } from '../../lib/visibleInterval';
// LABIB: the clock in the interface's language («1 د 4 ث» in Arabic, its units as Usage writes them)
import { clockWords } from '@labib/ui/appWords';
import { useLocale } from '../../lib/i18n';

/**
 * Elapsed time ("12s", "1m 4s") that writes its own text node every second, so ticking never re-renders React
 * (Synara's LiveElapsedTimer, MIT). Stops ticking while the window is hidden.
 */
export function LiveElapsed({ since, className }: { since: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const lang = useLocale(); // LABIB: in the interface's language
  useEffect(() => {
    const tick = () => { if (ref.current) ref.current.textContent = clockWords(Date.now() - since, lang); }; // LABIB: in the interface's language
    tick();
    return startVisibleInterval(tick, 1000);
  }, [since, lang]);
  return <span ref={ref} className={className}>{clockWords(Date.now() - since, lang)}</span>;
}
