'use client';
import { useEffect, useRef, useState } from 'react';
import type { MarkEyes } from '@labib/brand';
import { CodeField, useHold } from './Look';
import { Mark } from './Mark';
import { Words } from './Words';
import { askSignInCode, SIGN_IN_WORDS, signInWithCode, type SignInSaid } from '@/lib/signIn';
import type { Lang } from '@/lib/strings';

/** Signing in, and making an account: the email, then its code. `onToken`: this browser's new session. */
export function SignIn({ lang, onToken }: { lang: Lang; onToken: (token: string) => void }) {
  const w = SIGN_IN_WORDS[lang];
  const [step, setStep] = useState<'email' | 'code' | 'stopped'>('email');
  const [email, setEmail] = useState('');
  /** the address the code went to, as typed */
  const [to, setTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'check' | null>(null);
  const [slow, setSlow] = useState(false);
  const [err, setErr] = useState<SignInSaid | null>(null);
  const [note, setNote] = useState('');
  const [typing, setTyping] = useState(false);
  const [wait, hold] = useHold();
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const stoppedRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); if (step === 'stopped') stoppedRef.current?.focus(); }, [step]);

  const ask = async (address: string, first: boolean) => {
    setErr(null); setNote(''); setBusy('send');
    const t = setTimeout(() => setSlow(true), 8000);
    const r = await askSignInCode(address, lang);
    clearTimeout(t);
    setSlow(false); setBusy(null); setTo(address);
    if (r.sent || (first && r.said === 'recent')) {
      setCode(''); setStep('code'); hold(r.sent ? 30 : r.wait ?? 30);
      setNote(!r.sent ? w.said.recent : first ? '' : w.resent);
      codeRef.current?.focus();
      return;
    }
    if (r.wait) hold(r.wait);
    setErr(r.said === 'recent' ? 'rate' : r.said);
    if (r.said === 'email') emailRef.current?.focus();
  };
  const submitEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const v = email.trim();
    if (busy || (wait && v === to)) return;
    if (!v || !emailRef.current?.checkValidity()) { setErr('email'); emailRef.current?.focus(); return; }
    void ask(v, true);
  };
  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setNote('');
    if (code.length < 6) { setErr('digits'); codeRef.current?.focus(); return; }
    setErr(null); setBusy('check');
    const r = await signInWithCode(to, code);
    // the account's page takes this one's place, so the button stays busy till then
    if (r.token !== null) return onToken(r.token);
    setBusy(null);
    if (r.said === 'stopped') return setStep('stopped');
    if (r.said === 'expired') { setCode(''); hold(0); }
    setErr(r.said);
    codeRef.current?.focus();
  };

  const held = wait > 0 && email.trim() === to;
  const eyes: MarkEyes = step === 'stopped' ? 'closed' : busy ? 'end' : err ? (err === 'email' || err === 'code' || err === 'digits' ? 'down' : 'closed') : typing || step === 'code' ? 'down' : 'open';
  const problem = err ? <p className="alert alert-err" role="alert" id="enter-err"><Words text={w.said[err]} /></p> : null;
  return (
    <div className="enter" onFocus={(e) => setTyping(e.target instanceof HTMLInputElement)} onBlur={() => setTyping(false)}>
      <div className="enter-top"><Mark eyes={eyes} /></div>
      <div className="enter-sheet">
        {step === 'email' ? (
          <>
            <div><h1>{w.title}</h1><p>{w.lead}</p></div>
            <form noValidate onSubmit={submitEmail}>
              <div className="enter-field">
                <label htmlFor="acc-email">{w.email}</label>
                <input ref={emailRef} id="acc-email" name="email" type="email" dir="ltr" required maxLength={254} autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.com" aria-invalid={err === 'email' || undefined} aria-describedby={err ? 'enter-err' : undefined} value={email} onChange={(e) => { setEmail(e.target.value); setErr(null); }} />
              </div>
              {problem}
              <p className="enter-hint" role="status">{slow ? w.slow : ''}</p>
              <button type="submit" className="enter-go" disabled={!!busy || held}>{busy ? w.sending : held ? w.in(w.send, wait) : w.send}</button>
            </form>
            <p className="enter-hint">{w.firstTime}</p>
          </>
        ) : step === 'code' ? (
          <>
            <div><h1>{w.codeTitle}</h1><p><Words text={w.codeSent} parts={{ email: <bdi dir="ltr">{to}</bdi> }} /></p></div>
            <p className={note || slow ? 'alert enter-note' : 'enter-hint'} role="status">{slow ? w.slow : note}</p>
            <form noValidate onSubmit={(e) => void submitCode(e)}>
              <CodeField id="acc-code" label={w.code} value={code} bad={err === 'code' || err === 'digits' || err === 'expired'} describedBy={err ? 'enter-err' : undefined} inputRef={codeRef} onChange={(v) => { setCode(v); setErr(null); }} />
              {problem}
              <button type="submit" className="enter-go" disabled={!!busy}>{busy === 'check' ? w.checking : w.go}</button>
            </form>
            <p className="enter-hint"><Words text={w.noCode} /></p>
            <div className="enter-row">
              <button type="button" className="enter-quiet" disabled={!!busy || wait > 0} onClick={() => void ask(to, false)}>{busy === 'send' ? w.sending : wait ? w.in(w.again, wait) : w.again}</button>
              <button type="button" className="enter-quiet" disabled={!!busy} onClick={() => { setStep('email'); setErr(null); setNote(''); setTimeout(() => { emailRef.current?.focus(); emailRef.current?.select(); }); }}>{w.change}</button>
            </div>
          </>
        ) : <div><h1 ref={stoppedRef} tabIndex={-1}>{w.stoppedTitle}</h1><p><Words text={w.said.stopped} /></p></div>}
      </div>
    </div>
  );
}
