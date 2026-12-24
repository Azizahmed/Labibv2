'use client';
import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/strings';
import { askCode, codeDigits, confirmCode, EMAIL_WORDS, emailStatus, type AccountEmail, type EmailSaid } from '@/lib/verifyEmail';

/** "Verified" / "Not verified" beside the address; nothing where the server doesn't say */
export function EmailStatus({ lang, account }: { lang: Lang; account: AccountEmail }) {
  const status = emailStatus(account);
  if (!status) return null;
  return <span className={status === 'verified' ? 'pill pill-ok' : 'pill pill-warn'}>{EMAIL_WORDS[lang][status === 'verified' ? 'yes' : 'no']}</span>;
}

/** The code: asked for, typed, asked for again; only for an account the server says it can confirm. */
export function VerifyEmail({ lang, token, account, onVerified, onEnded }: {
  lang: Lang; token: string; account: AccountEmail; onVerified: () => void; onEnded: () => void;
}) {
  const w = EMAIL_WORDS[lang];
  const confirm = account.confirmEmail;
  const [sent, setSent] = useState(() => (confirm?.codeUntil ?? 0) > Date.now());
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<EmailSaid | null>(null);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  if (!confirm) return null;

  const run = async (fn: () => Promise<EmailSaid>): Promise<void> => {
    setBusy(true);
    setSaid(null);
    try {
      const s = await fn();
      setSaid(s);
      if (s === 'verified') onVerified();
    } catch { onEnded(); } finally { setBusy(false); }
  };
  const ask = () => run(async () => {
    const r = await askCode(token);
    if (r.wait) setWait(Math.ceil(r.wait));
    if (r.said === 'sent' || r.said === 'wait') setSent(true);
    return r.said;
  });
  const again = wait ? w.in(wait) : sent ? w.again : w.ask;
  const problem = said && said !== 'sent' && said !== 'verified';
  return (
    <section className="panel-card" aria-labelledby="verify-title">
      <div className="panel-card-head"><h2 id="verify-title">{w.title}</h2><EmailStatus lang={lang} account={account} /></div>
      <p className="field-hint" style={{ marginBottom: 14 }}>{w.why}</p>
      {problem ? <div className="alert alert-err" role="alert">{w.said[said]}</div> : sent ? <p role="status" style={{ marginBottom: 14 }}>{w.said.sent}</p> : null}
      {sent ? (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => confirmCode(token, code, confirm.password ? password : undefined)); }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            <div className="field" style={{ flex: '0 1 200px' }}>
              <label htmlFor="ver-code">{w.code}</label>
              <input id="ver-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" required value={code} aria-invalid={said === 'code' || said === 'expired'} onChange={(e) => setCode(codeDigits(e.target.value))} />
            </div>
            {confirm.password ? (
              <div className="field" style={{ flex: '1 1 220px', maxWidth: 340 }}>
                <label htmlFor="ver-pw">{w.password}</label>
                <input id="ver-pw" type="password" dir="ltr" autoComplete="current-password" required value={password} aria-invalid={said === 'password'} onChange={(e) => setPassword(e.target.value)} />
              </div>
            ) : null}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="submit" className="button button-sm" disabled={busy || code.length !== 6 || (confirm.password && !password)}>{w.confirm}</button>
            <button type="button" className="button button-outline button-sm" disabled={busy || wait > 0} onClick={() => void ask()}>{again}</button>
          </div>
        </form>
      ) : <button type="button" className="button button-sm" disabled={busy || wait > 0} onClick={() => void ask()}>{again}</button>}
    </section>
  );
}
