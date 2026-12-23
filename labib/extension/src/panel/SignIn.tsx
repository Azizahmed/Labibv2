/** The three ways in, one at a time on a quiet page. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { APP, markSvg } from '@labib/brand';
import { spacedCode } from '@labib/bridge/requests';
import type { SignInView } from '../shared/types';
import { client, clock, failureText, langOf, useModel, useT } from './client';
import { Button, Field, IconButton, Spinner, TextInput, useNow } from './ui';

function Frame({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  const t = useT();
  const lang = langOf(useModel().state);
  return (
    <main className="signin">
      {onBack ? <IconButton className="signin-back" name="back" flip label={t('back')} onClick={onBack} /> : null}
      <div className="signin-in">
        <div className="brand"><span className="mark" aria-hidden dangerouslySetInnerHTML={{ __html: markSvg }} /><span className="word">{lang === 'ar' ? APP.nameAr : APP.name}</span></div>
        {children}
      </div>
    </main>
  );
}

/** what `parseIdentifier` on the server takes, near enough to catch a slip before it is sent */
export function looksLikeId(v: string): 'email' | 'phone' | null {
  const s = v.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'email';
  const digits = s.replace(/[\s()-]/g, '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  return /^\+?\d{8,15}$/.test(digits) ? 'phone' : null;
}

function Start({ v }: { v: Extract<SignInView, { step: 'start' }> }) {
  const t = useT();
  const lang = langOf(useModel().state);
  const [id, setId] = useState(() => sessionStorage.getItem('id') ?? '');
  const [bad, setBad] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const ready = (needEmail: boolean): string | null => {
    const kind = looksLikeId(id);
    if (!kind || (needEmail && kind !== 'email')) { setBad(t(needEmail && kind ? 'in.id.email' : 'in.id.bad')); field.current?.focus(); return null; }
    setBad(null);
    sessionStorage.setItem('id', id.trim());
    return id.trim();
  };
  const apps = (e: FormEvent) => { e.preventDefault(); const identifier = ready(false); if (identifier) void client.try(() => client.call('signIn.apps', { identifier })); };
  return (
    <Frame>
      <h1>{t('in.title')}</h1>
      <p className="sub">{t('in.sub')}</p>
      <form onSubmit={apps} noValidate>
        <Field label={t('in.id')} error={bad ?? (v.error ? failureText(lang, v.error) : null)}>
          {(fid, d) => <TextInput ref={field} id={fid} aria-describedby={d} aria-invalid={!!bad || undefined} name="identifier" autoComplete="username" inputMode="email" dir="ltr" spellCheck={false} autoCapitalize="none" placeholder={t('in.id.hint')} value={id} onChange={(e) => { setId(e.target.value); setBad(null); }} />}
        </Field>
        <Button kind="main" type="submit" busy={v.busy === 'apps'} disabled={!!v.busy}>{t('in.apps')}</Button>
      </form>
      <div className="or"><span>{t('in.or')}</span></div>
      <Button busy={v.busy === 'web'} disabled={!!v.busy && v.busy !== 'web'} onClick={() => void client.try(() => client.call('signIn.web'))}>{t(v.busy === 'web' ? 'in.web.busy' : 'in.web')}</Button>
      <button type="button" className="link" disabled={!!v.busy} onClick={() => { const identifier = ready(true); if (identifier) void client.try(() => client.call('signIn.code', { identifier })); }}>{v.busy === 'code' ? <Spinner /> : null}{t('in.code')}</button>
    </Frame>
  );
}

export function CodeShown({ code, label }: { code: string; label: string }) {
  return <output className="bigcode" aria-label={label} dir="ltr">{spacedCode(code.replace(/\s/g, ''))}</output>;
}

function Waiting({ v }: { v: Extract<SignInView, { step: 'waiting' }> }) {
  const t = useT();
  const lang = langOf(useModel().state);
  const now = useNow();
  const cancel = () => void client.try(() => client.call('signIn.cancel'));
  const wait = v.resendAt - now;
  return (
    <Frame onBack={cancel}>
      <h1>{t('wait.title')}</h1>
      <p className="sub">{t('wait.sub')}</p>
      <div className={v.ended ? 'codebox off' : 'codebox'}><CodeShown code={v.code} label={t('code.label')} />
        <p role="status">{v.ended ? (v.error ? failureText(lang, v.error) : t('wait.ended')) : <><Spinner /> {t('wait.left', { time: clock(v.expiresAt - now) })}</>}</p>
      </div>
      <p className="hint">{t('wait.for', { name: v.identifier })}</p>
      <Button kind={v.ended ? 'main' : 'plain'} busy={!!v.busy} disabled={wait > 0} onClick={() => void client.try(() => client.call('signIn.resend'))}>{wait > 0 ? t('wait.again.in', { time: clock(wait) }) : t('wait.again')}</Button>
      <button type="button" className="link" onClick={cancel}>{t('cancel')}</button>
      <p className="hint">{t('wait.none')}</p>
    </Frame>
  );
}

function Code({ v }: { v: Extract<SignInView, { step: 'code' }> }) {
  const t = useT();
  const lang = langOf(useModel().state);
  const now = useNow();
  const [code, setCode] = useState('');
  const sent = useRef('');
  const verify = (c: string) => { sent.current = c; void client.try(() => client.call('signIn.verify', { code: c })); };
  // a wrong code is cleared, so the next six digits go by themselves
  useEffect(() => { if (v.error && !v.busy) setCode((c) => (c === sent.current ? '' : c)); }, [v.error, v.busy]);
  const wait = v.resendAt - now;
  return (
    <Frame onBack={() => void client.try(() => client.call('signIn.cancel'))}>
      <h1>{t('code.title')}</h1>
      <p className="sub">{t('code.sub', { name: v.identifier })}</p>
      <form onSubmit={(e) => { e.preventDefault(); verify(code); }} noValidate>
        <Field label={t('code.label')} error={v.error ? failureText(lang, v.error) : null}>
          {(id, d) => <TextInput id={id} aria-describedby={d} className="digits" autoFocus dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} disabled={v.busy === 'verify'} onChange={(e) => { const c = e.target.value.replace(/[^\d٠-٩۰-۹]/g, '').slice(0, 6); setCode(c); if (c.length === 6 && c !== code) verify(c); }} />}
        </Field>
        <Button kind="main" type="submit" busy={v.busy === 'verify'} disabled={code.length !== 6}>{t('code.go')}</Button>
      </form>
      <button type="button" className="link" disabled={wait > 0 || !!v.busy} onClick={() => void client.try(() => client.call('signIn.resend'))}>{wait > 0 ? t('code.again.in', { time: clock(wait) }) : t('code.again')}</button>
    </Frame>
  );
}

export function SignIn({ view }: { view: SignInView }) { return view.step === 'waiting' ? <Waiting v={view} /> : view.step === 'code' ? <Code v={view} /> : <Start v={view} />; }
