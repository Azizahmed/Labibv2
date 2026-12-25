'use client';
/** The parts the website's sign-in and the email check share: the six-digit code field and the wait before another email. */
import { useEffect, useState } from 'react';
import { codeDigits } from '@/lib/signIn';

/** six boxes drawn under one ordinary input, so paste, a phone's autofill and a screen reader work as anywhere */
export function CodeField({ id, label, value, bad, describedBy, inputRef, onChange }: {
  id: string; label: string; value: string; bad?: boolean; describedBy?: string; inputRef?: React.Ref<HTMLInputElement>; onChange: (v: string) => void;
}) {
  return (
    <div className="enter-field">
      <label htmlFor={id}>{label}</label>
      <div className={bad ? 'slots bad' : 'slots'}>
        <span aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i === Math.min(value.length, 5) ? 'at' : undefined}>{value[i] ?? ''}</i>)}</span>
        <input ref={inputRef} id={id} name="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={12} required aria-invalid={bad || undefined} aria-describedby={describedBy} value={value} onChange={(e) => onChange(codeDigits(e.target.value))} />
      </div>
    </div>
  );
}

/** seconds left before something may be asked for again, by the clock (a sleeping tab doesn't stretch it) */
export function useHold(): [number, (seconds: number) => void] {
  const [end, setEnd] = useState(0);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const go = () => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    go();
    if (end <= Date.now()) return;
    const t = setInterval(go, 500);
    return () => clearInterval(t);
  }, [end]);
  return [left, (seconds) => { setEnd(Date.now() + seconds * 1000); setLeft(seconds); }];
}
