'use client';
/**
 * The look the website's sign-in shares with the backend's pages: colours, font and the moving mark, all from
 * @labib/brand (webLook.ts, mark.ts). It holds inside `.enter` alone; the rest of the site keeps its own.
 */
import { useEffect, useState } from 'react';
import { markParts, WEB_FONT, webFontCss, webVars, type MarkEyes } from '@labib/brand';
import '../../packages/brand/src/mark.css';
import { codeDigits } from '@/lib/signIn';
import { SUPPORT_EMAIL } from '@/lib/site';

/* light only, like the site around it */
const CSS = `${webFontCss((f) => `/brand/${f}`)}.enter{${webVars('light')};font-family:${WEB_FONT.stack}}`;
export const Look = () => <style dangerouslySetInnerHTML={{ __html: CSS }} />;

export function Mark({ eyes }: { eyes: MarkEyes }) {
  const m = markParts('labib');
  return <svg className="mark" viewBox={m.viewBox} width={m.width} data-eyes={eyes} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: m.inner }} />;
}

/** a line of words with `{support}` and other `{name}` parts put in */
export function Words({ text, parts = {} }: { text: string; parts?: Record<string, React.ReactNode> }) {
  const all: Record<string, React.ReactNode> = { support: <a href={`mailto:${SUPPORT_EMAIL}`}><bdi dir="ltr">{SUPPORT_EMAIL}</bdi></a>, ...parts };
  return <>{text.split(/(\{\w+\})/).map((p, i) => { const k = /^\{(\w+)\}$/.exec(p)?.[1]; return <span key={i}>{k && k in all ? all[k] : p}</span>; })}</>;
}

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
