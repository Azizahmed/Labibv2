/** The panel's small parts. */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { APP, markParts, type MarkEyes } from '@labib/brand';
import { LabibAvatar, avatarForBot, type TurnPhase } from '@labib/avatar';
import type { Bot, Group, Part } from '@appubot/protocol';
import { botWorkMood, firstStrongDir, groupTileLayout } from '@appubot/chat-core';
import type { Lang } from '../shared/types';
import { digitsOf } from '../shared/code';
import { useT } from './client';

const PATHS = {
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', send: 'M12 19V5M6 11l6-6 6 6', stop: 'M7 7h10v10H7z', mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1.5-2-3.5-2.4.9a7 7 0 0 0-1.7-1L14.5 4h-5l-.4 2.9a7 7 0 0 0-1.7 1L5 7 3 10.5 5 12l-2 1.5L5 17l2.4-.9a7 7 0 0 0 1.7 1l.4 2.9h5l.4-2.9a7 7 0 0 0 1.7-1L19 17l2-3.5z',
  tab: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18', chats: 'M4 6h16M4 12h16M4 18h10', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4', down: 'M6 10l6 6 6-6', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  pc: 'M4 5h16v11H4zM9 20h6M12 16v4', cloud: 'M7 18a4 4 0 0 1-.5-7.97A6 6 0 0 1 18 9.5 4.3 4.3 0 0 1 17.5 18z', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', check: 'M5 12.5l4.5 4.5L19 7.5',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 18, flip }: { name: IconName; size?: number; flip?: boolean }) {
  return <svg className={flip ? 'icon flip' : 'icon'} width={size} height={size} viewBox="0 0 24 24" fill={name === 'stop' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>;
}

export function Button({ kind = 'plain', busy, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'plain' | 'quiet' | 'danger'; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={`btn ${kind} ${className}`}>{busy ? <Spinner /> : null}<span>{children}</span></button>;
}
export function IconButton({ name, label, flip, size, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { name: IconName; label: string; flip?: boolean; size?: number }) {
  return <button type="button" {...p} className={`ibtn ${className}`} aria-label={label} title={label}><Icon name={name} {...(flip ? { flip } : {})} {...(size ? { size } : {})} /></button>;
}
export const Spinner = () => <span className="spin" aria-hidden />;

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (id: string, described: string | undefined) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id, error || hint ? `${id}-d` : undefined)}{error ? <p id={`${id}-d`} className="err" role="alert">{error}</p> : hint ? <p id={`${id}-d`} className="hint">{hint}</p> : null}</div>;
}
export function TextInput(p: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) { return <input {...p} className={`input ${p.className ?? ''}`} dir={p.dir ?? 'auto'} />; }
/**
 * The six digits of a code, as the website asks for them: six boxes drawn under one ordinary input, so paste, the
 * browser's own filling in and a screen reader work as anywhere. The boxes run left to right in either language.
 */
export function CodeInput({ id, value, bad, disabled, described, onChange }: { id: string; value: string; bad?: boolean; disabled?: boolean; described?: string; onChange: (digits: string) => void }) {
  return (
    <div className={bad ? 'slots bad' : 'slots'}>
      <span aria-hidden>{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i === Math.min(value.length, 5) ? 'at' : undefined}>{value[i] ?? ''}</i>)}</span>
      <input id={id} name="code" dir="ltr" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={12} disabled={disabled} aria-invalid={bad || undefined} aria-describedby={described} value={value} onChange={(e) => onChange(digitsOf(e.target.value))} />
    </div>
  );
}
export function Switch({ on, onChange, label, sub, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; sub?: string; disabled?: boolean }) {
  return <label className="switch"><span>{label}{sub ? <small>{sub}</small> : null}</span><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><i aria-hidden /></label>;
}
export function Choice<V extends string>({ value, options, onChange, label }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; label: string }) {
  return <div className="choice" role="radiogroup" aria-label={label}>{options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

/** The sign-in's look, the website's own (labib/server look.ts): Labib's face over the edge of one card, the name and the other language above it. */
export function Front({ lang, eyes = 'open', onBack, onLang, children }: { lang: Lang; eyes?: MarkEyes; onBack?: { label: string; go: () => void }; onLang?: (lang: Lang) => void; children: ReactNode }) {
  const m = markParts('labib');
  const other = lang === 'ar' ? 'en' : 'ar';
  return (
    <main className="front">
      <header>{onBack ? <IconButton name="back" flip label={onBack.label} onClick={onBack.go} /> : <b>{lang === 'ar' ? APP.nameAr : APP.name}</b>}{onLang ? <button type="button" lang={other} onClick={() => onLang(other)}>{other === 'ar' ? 'العربية' : 'English'}</button> : null}</header>
      <div className="front-in">
        <div className="front-face"><svg className="mark" viewBox={m.viewBox} width={m.width} data-eyes={eyes} aria-hidden focusable="false" dangerouslySetInnerHTML={{ __html: m.inner }} /></div>
        <div className="front-card">{children}</div>
      </div>
    </main>
  );
}

export function Page({ title, onBack, right, children, foot }: { title: ReactNode; onBack?: () => void; right?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  const t = useT();
  return <main className="page"><header className="bar">{onBack ? <IconButton name="back" flip label={t('back')} onClick={onBack} /> : null}<h1>{title}</h1>{right}</header><div className="body">{children}</div>{foot ? <footer className="foot">{foot}</footer> : null}</main>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}><div className="sheet-in"><header><h2>{title}</h2><IconButton name="close" label={t('close')} onClick={onClose} /></header>{children}</div></dialog>;
}

/** what an answer being written is doing: thinking, using a tool or an app, or writing its words */
export function doingOf(parts: readonly Part[] | undefined): TurnPhase {
  const mood = botWorkMood(parts);
  return mood === 'tool' ? 'working' : mood === 'typing' ? 'writing' : 'thinking';
}
/** `working`: it is at work, or what it is doing where that is known (`doingOf`) */
export function Face({ bot, size, waiting, working }: { bot: Bot | undefined; size: number; waiting?: boolean; working?: boolean | TurnPhase }) {
  return <span className="face" style={{ width: size, height: size }}><LabibAvatar style={bot ? avatarForBot(bot) : null} size={size} activity={{ ...(waiting ? { waiting } : {}), ...(working ? { turn: working === true ? 'working' as const : working } : {}) }} /></span>;
}
export function GroupFace({ group, bots, size }: { group: Group; bots: readonly Bot[]; size: number }) {
  const members = group.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => !!b).slice(0, 4);
  const l = groupTileLayout(Math.max(1, members.length), size);
  return <span className="face group" style={{ width: size, height: size }}>{members.map((b, i) => <span key={b.id} style={{ position: 'absolute', left: (l.points[i]?.x ?? 0) - l.avatar / 2, top: (l.points[i]?.y ?? 0) - l.avatar / 2 }}><LabibAvatar style={avatarForBot(b)} size={l.avatar} /></span>)}</span>;
}

/** a text's own direction, whatever the panel's */
export const dirOf = (text: string): 'rtl' | 'ltr' | 'auto' => firstStrongDir(text) ?? 'auto';

export function useNow(everyMs = 1000, on = true): number {
  const [now, set] = useState(Date.now);
  useEffect(() => { if (!on) return undefined; set(Date.now()); const i = setInterval(() => set(Date.now()), everyMs); return () => clearInterval(i); }, [everyMs, on]);
  return now;
}
