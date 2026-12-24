/**
 * LABIB: confirming the account's email: "Send me a code", the 6 digits (and the account's password where it has one,
 * which the server asks for with the code), another code once its wait is over. The same form in Settings › Account and
 * in the dialog, which the notice and every refusal open.
 */
import { useEffect, useState } from 'react';
import { t } from '@appubot/chat-core';
import { iso } from '@labib/ui/accountPages';
import { Button, Dialog, FIELD_HINT, Field, Input } from '../../components/ui';
import { errorMessage } from '../../lib/gateway';
import { dismissToast, pushToast, useStore } from '../../lib/store';
import { SUPPORT_EMAIL } from '../support/support';
import { useCloud } from './cloudAccount';
import { askEmailCode, codeDigits, openConfirmEmail, sendEmailCode, useCodeWait } from './emailAsk';

/** seconds until another code may be asked for, counting down */
function useWait(): number {
  const until = useCodeWait((s) => s.until);
  const [now, setNow] = useState(Date.now);
  const waiting = until > now;
  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const every = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(every);
  }, [until, waiting]);
  return waiting ? Math.ceil((until - now) / 1000) : 0;
}

export function ConfirmEmailForm({ autoFocus }: { autoFocus?: boolean }) {
  const email = useCloud((s) => s.view?.account?.email ?? '');
  const confirm = useCloud((s) => s.view?.account?.confirmEmail);
  const [sent, setSent] = useState(() => (confirm?.codeUntil ?? 0) > Date.now());
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'send' | 'confirm' | null>(null);
  const [said, setSaid] = useState<{ line: string; of: 'code' | 'password' | 'all' } | null>(null);
  const wait = useWait();
  // a code asked for elsewhere (the sign-up's own, the dialog, another device)
  const waiting = (confirm?.codeUntil ?? 0) > Date.now();
  useEffect(() => { if (waiting) setSent(true); }, [waiting]);
  if (!confirm) return null;

  const run = async (what: 'send' | 'confirm', fn: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(what);
    setSaid(null);
    try { await fn(); } catch (e) { setSaid({ line: errorMessage(e), of: 'all' }); } finally { setBusy(null); }
  };
  const send = (): Promise<void> => run('send', async () => {
    const state = await askEmailCode();
    if (state === 'sent') { setSent(true); setCode(''); }
    // too soon after the last one: that one still works, so its field shows and the button counts down
    else if (state === 'wait') { setSent(true); setSaid({ line: t('labib.acct.email.wait'), of: 'all' }); }
    else if (state === 'undeliverable') setSaid({ line: t('labib.acct.email.undeliverable', { support: iso(SUPPORT_EMAIL) }), of: 'all' });
  });
  const verify = (): Promise<void> => run('confirm', async () => {
    const state = await sendEmailCode(code, confirm.password ? password : undefined);
    if (state === 'code') setSaid({ line: t('labib.acct.email.wrong'), of: 'code' });
    else if (state === 'expired') setSaid({ line: t('labib.acct.email.expired'), of: 'code' });
    else if (state === 'password') setSaid({ line: t('labib.acct.email.badPassword'), of: 'password' });
    else if (state === 'wait') setSaid({ line: t('labib.acct.email.tooMany'), of: 'all' });
  });
  const ready = code.length === 6 && (!confirm.password || !!password);
  const again = !wait ? t('labib.acct.email.again') : wait > 90 ? t('labib.acct.email.againMin', { n: Math.ceil(wait / 60) }) : t('labib.acct.email.againIn', { n: wait });
  const problem = said ? <p role="alert" className="text-note leading-normal text-danger">{said.line}</p> : null;

  if (!sent) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className={FIELD_HINT}>{t('labib.acct.email.lead', { email: iso(email) })}</p>
        {problem}
        <Button size="sm" variant="primary" loading={busy === 'send'} disabled={!!wait} onClick={() => void send()} data-autofocus={autoFocus ? '' : undefined}>
          {wait ? again : t('labib.acct.email.send')}
        </Button>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (ready) void verify(); }}>
      <p role="status" className={FIELD_HINT}>{t('labib.acct.email.sent', { email: iso(email) })}</p>
      <div className="flex flex-wrap gap-3">
        <Field label={t('labib.acct.email.code')} className="w-44">
          <Input
            dir="ltr" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className="text-start tabular-nums tracking-[0.2em]"
            autoFocus={autoFocus} value={code} aria-invalid={said?.of === 'code'} onChange={(e) => { setCode(codeDigits(e.target.value)); if (said?.of === 'code') setSaid(null); }}
          />
        </Field>
        {confirm.password ? (
          <Field label={t('labib.acct.email.password')} className="min-w-44 flex-1">
            <Input
              type="password" dir="ltr" autoComplete="current-password" className="text-start"
              value={password} aria-invalid={said?.of === 'password'} onChange={(e) => { setPassword(e.target.value); if (said?.of === 'password') setSaid(null); }}
            />
          </Field>
        ) : null}
      </div>
      {problem}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="primary" loading={busy === 'confirm'} disabled={!ready}>{t('labib.acct.email.confirm')}</Button>
        <Button size="sm" variant="ghost" className="tabular-nums" loading={busy === 'send'} disabled={!!wait} onClick={() => void send()}>{again}</Button>
      </div>
    </form>
  );
}

export function ConfirmEmailDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const needed = useCloud((s) => !!s.view?.account?.confirmEmail);
  // confirmed (here, or on another device meanwhile): nothing left to ask
  useEffect(() => { if (open && !needed) onClose(); }, [open, needed, onClose]);
  return (
    <Dialog open={open && needed} onClose={onClose} size="sm" title={t('labib.acct.email.title')} description={t('labib.acct.email.why')}>
      <div className="pb-1"><ConfirmEmailForm autoFocus /></div>
    </Dialog>
  );
}

const NOTICE = 'confirm-email';
/** closed with "Not now": quiet until the window is opened anew, or another account signs in */
let closedFor: string | null = null;

/** The one place outside Settings: a card in the corner, which never holds anything up. It draws nothing itself. */
export function EmailNotice() {
  const id = useCloud((s) => (s.view?.account?.confirmEmail ? s.view.account.id : null));
  const email = useCloud((s) => s.view?.account?.email ?? '');
  // Settings › Account has the form itself, and the dialog is the form
  const asking = useStore((s) => s.settingsSection === 'account' || s.modal?.kind === 'confirm-email');
  useEffect(() => {
    if (!id || asking || closedFor === id) return;
    const close = (): void => { closedFor = id; dismissToast(NOTICE); };
    pushToast({
      id: NOTICE, source: NOTICE, level: 'info', sticky: true,
      title: t('labib.acct.email.title'), body: t('labib.acct.email.notice', { email: iso(email) }), onClose: close,
      actions: [
        { label: t('labib.ft.cloud.notNow'), onClick: close },
        { label: t('labib.acct.email.enter'), primary: true, onClick: () => { close(); openConfirmEmail(); } },
      ],
    });
    return () => dismissToast(NOTICE);
  }, [id, email, asking]);
  return null;
}
