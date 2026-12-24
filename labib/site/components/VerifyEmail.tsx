'use client';
import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/strings';
import { CodeField, useHold } from './Look';
import { Words } from './Words';
import { askCode, confirmCode, EMAIL_WORDS, emailStatus, type AccountEmail, type EmailSaid } from '@/lib/verifyEmail';

/** "Verified" / "Not verified" beside the address; nothing where the server doesn't say */
export function EmailStatus({ lang, account }: { lang: Lang; account: AccountEmail }) {
  const status = emailStatus(account);
  if (!status) return null;
  return <span className={status === 'verified' ? 'pill pill-ok' : 'pill pill-warn'}>{EMAIL_WORDS[lang][status === 'verified' ? 'yes' : 'no']}</span>;
}

/**
 * The code: asked for, typed, asked for again; only for an account the server says it can confirm. `onVerified` gets this
 * browser's new session when confirming ended the old one (an account that had a password, lib/verifyEmail.ts).
 */
export function VerifyEmail({ lang, token, account, onVerified, onEnded }: {
  lang: Lang; token: string; account: AccountEmail; onVerified: (fresh?: string) => void; onEnded: () => void;
}) {
  const w = EMAIL_WORDS[lang];
  const confirm = account.confirmEmail;
  const [sent, setSent] = useState(() => (confirm?.codeUntil ?? 0) > Date.now());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<EmailSaid | null>(null);
  const [wait, hold] = useHold();
  const codeRef = useRef<HTMLInputElement>(null);
  const asked = useRef(false);
  useEffect(() => { if (sent && asked.current) codeRef.current?.focus(); }, [sent]);
  if (!confirm) return null;

  const run = async (fn: () => Promise<EmailSaid | { token: string }>): Promise<void> => {
    setBusy(true);
    setSaid(null);
    try {
      const s = await fn();
      if (typeof s === 'object') { onVerified(s.token); return; }
      setSaid(s);
      if (s === 'verified') onVerified();
      if (s === 'expired') { setCode(''); hold(0); }
      if (s === 'code' || s === 'expired') codeRef.current?.focus();
    } catch { onEnded(); } finally { setBusy(false); }
  };
  const ask = () => run(async () => {
    asked.current = true;
    const r = await askCode(token, lang);
    if (r.wait) hold(Math.ceil(r.wait));
    if (r.said === 'sent' || r.said === 'wait') setSent(true);
    return r.said;
  });
  const again = wait ? w.in(wait) : sent ? w.again : w.ask;
  const problem = said && said !== 'sent' && said !== 'verified';
  return (
    <section className="enter enter-card" aria-labelledby="verify-title">
      <h2 id="verify-title">{w.title}</h2>
      <p>{sent ? w.said.sent : w.why}</p>
      {confirm.password ? <p className="enter-hint">{w.others}</p> : null}
      {problem ? <p className="alert alert-err" role="alert" id="ver-err"><Words text={w.said[said]} /></p> : <p className="sr" role="status">{said === 'sent' ? w.said.sent : ''}</p>}
      {sent ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (code.length < 6) { codeRef.current?.focus(); return; } void run(() => confirmCode(token, account, code)); }}>
          <CodeField id="ver-code" label={w.code} value={code} bad={said === 'code' || said === 'expired'} describedBy={problem ? 'ver-err' : undefined} inputRef={codeRef} onChange={(v) => { setCode(v); setSaid(null); }} />
          <div className="enter-row">
            <button type="submit" className="enter-go" disabled={busy || code.length !== 6}>{w.confirm}</button>
            <button type="button" className="enter-quiet" disabled={busy || wait > 0} onClick={() => void ask()}>{again}</button>
          </div>
        </form>
      ) : <div className="enter-row"><button type="button" className="enter-go" disabled={busy || wait > 0} onClick={() => void ask()}>{again}</button></div>}
    </section>
  );
}
