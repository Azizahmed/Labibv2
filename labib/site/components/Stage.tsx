'use client';
/**
 * The first screen's example at work: allow it and it counts down with Undo, reject it and nothing is sent, as in the
 * app. What it shows is drawn at build time (components/Demo.tsx); this only moves between its steps.
 */
import { useEffect, useRef, useState } from 'react';

type Step = 'ask' | 'count' | 'sent' | 'no';

export function Stage({ seconds, children }: { seconds: number; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const [now, setNow] = useState<Step>('ask');
  useEffect(() => {
    const el = root.current!;
    // the button that was pressed is gone: the next step's first button takes its place
    if (moved.current) el.querySelector<HTMLElement>(`[data-step='${now}'] button`)?.focus({ preventScroll: true });
    moved.current = false;
    if (now !== 'count') return;
    const left = el.querySelector('[data-left]')!;
    const end = Date.now() + seconds * 1000;
    const tick = () => {
      const n = Math.ceil((end - Date.now()) / 1000);
      left.textContent = String(Math.max(0, n));
      if (n > 0) return;
      moved.current = el.contains(document.activeElement);
      setNow('sent');
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [now, seconds]);
  return (
    <div className="stage" data-now={now} ref={root} onClick={(e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act as Step | undefined;
      if (act) { moved.current = true; setNow(act); }
    }}>
      {children}
    </div>
  );
}
