'use client';
/**
 * The subscriber's page (/account/): signing in, then the account in four sections. It asks the server and does what is
 * pressed; what it shows is in components/AccountParts.tsx and its words in lib/accountWords.ts. `faces`: the ready
 * agents' pictures, read from the catalogue when the site is built.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { OverviewView, PaymentsView, PlanView, ProfileView, Side, type Backup, type Interval, type Overview, type Payment, type PlanPreview } from '../AccountParts';
import { ChangeEmail, DiscountCode, SupportView } from '../AccountSupport';
import { Footer, Header } from '../Chrome';
import { Mark } from '../Mark';
import { SignIn } from '../SignIn';
import { VerifyEmail } from '../VerifyEmail';
import { say, type AccountPart, type AccountWord, type PhotoAllowance, type VoiceAllowance } from '@/lib/accountWords';
import { apiFetch, ApiClientError, loadCustomerToken, partOf, saveCustomerToken, sessionFromPass } from '@/lib/api';
import { refusalText } from '@/lib/billingWords';
import type { Lang } from '@/lib/strings';
import { EMAIL_WORDS } from '@/lib/verifyEmail';

const PARTS: AccountPart[] = ['overview', 'plan', 'billing', 'support', 'profile'];
/** coming back to the page (from the payment, say) reads the account again, at most this often */
const STALE_MS = 20_000;

export function AccountPortal({ lang, faces }: { lang: Lang; faces: string[] }) {
  const [token, setToken] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [part, setPart] = useState<AccountPart>('overview');
  const [data, setData] = useState<Overview | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [voice, setVoice] = useState<VoiceAllowance | null>(null);
  const [photos, setPhotos] = useState<PhotoAllowance | null>(null);
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  /** what the plans' prices are for: what they pay now, until they pick the other */
  const [picked, setInterval] = useState<Interval | null>(null);
  const interval = picked ?? data?.account.subscription?.interval ?? 'monthly';
  const [preview, setPreview] = useState<{ plan: string; interval: Interval; data: PlanPreview } | null>(null);

  // the page changed under a person who just typed a code or picked a section: say where they are
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const readAt = useRef(0);
  useEffect(() => { if (data && moved.current) { moved.current = false; heading.current?.focus({ preventScroll: true }); } }, [data, part]);

  const refresh = useCallback(async (tok: string) => {
    setLoading(true);
    readAt.current = Date.now();
    try {
      const [ov, pay, vc, ph] = await Promise.all([
        apiFetch<Overview>('/v1/overview', { token: tok }),
        apiFetch<{ items: Payment[] }>('/v1/billing/payments', { token: tok }).catch(() => ({ items: [] })),
        apiFetch<VoiceAllowance>('/v1/voice/allowance', { token: tok }).catch(() => null),
        apiFetch<PhotoAllowance>('/v1/photos/allowance', { token: tok }).catch(() => null),
      ]);
      setData(ov);
      setPayments(pay.items ?? []);
      setVoice(vc);
      setPhotos(ph);
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        saveCustomerToken(null);
        setToken(null);
        setData(null);
      }
    } finally {
      setLoading(false);
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    const hash = location.hash;
    const at = partOf(hash) as AccountPart;
    if (PARTS.includes(at)) setPart(at);
    // a pass is spent once: it leaves the address before anything else, and the page still opens signed in without it
    if (hash.includes('&')) history.replaceState(null, '', `#${at}`);
    void sessionFromPass(hash).then((fresh) => {
      if (fresh) saveCustomerToken(fresh);
      const saved = fresh ?? loadCustomerToken();
      if (!saved) { setBooting(false); return; }
      setToken(saved);
      void refresh(saved);
    });
  }, [refresh]);

  useEffect(() => {
    if (!token) return;
    const back = () => { if (!document.hidden && Date.now() - readAt.current > STALE_MS) void refresh(token); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [token, refresh]);

  /** signed in here, or signed in again after the email was confirmed */
  const enter = (tok: string) => {
    moved.current = true;
    saveCustomerToken(tok);
    setToken(tok);
    setNote(null);
    void refresh(tok);
  };
  const go = (to: AccountPart) => {
    if (to === part) return;
    moved.current = true;
    setPart(to);
    setNote(null);
    setPreview(null);
    history.replaceState(null, '', to === 'overview' ? location.pathname : `#${to}`);
    scrollTo({ top: 0 });
  };
  const signOut = async () => {
    if (token) await apiFetch('/v1/auth/signout', { method: 'POST', token }).catch(() => undefined);
    saveCustomerToken(null);
    setToken(null);
    setData(null);
    setPayments([]);
    setVoice(null);
    setPhotos(null);
    setBackups(null);
    setPreview(null);
    setNote(null);
    setPart('overview');
    history.replaceState(null, '', location.pathname);
  };

  /** one request at a time; what it says when it worked, or why it didn't */
  const run = async (work: (tok: string) => Promise<AccountWord | { text: string } | void>, again = true) => {
    if (!token || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const said = await work(token);
      if (said) setNote({ ok: true, text: typeof said === 'string' ? say(lang, said) : said.text });
      if (again) await refresh(token);
    } catch (e) {
      const unverified = e instanceof ApiClientError && e.code === 'email_unverified' && !!data?.account.confirmEmail;
      setNote({ ok: false, text: unverified ? EMAIL_WORDS[lang].said.needed : refusalText(e, lang) });
    } finally {
      setBusy(false);
    }
  };

  const start = () => run(async (tok) => { await apiFetch('/v1/computer/start', { method: 'POST', token: tok }); return 'startSent'; });
  const repair = (kind: 'update' | 'recover') => run(async (tok) => {
    const r = await apiFetch<{ repair: unknown; message?: string }>('/v1/computer/repair', { method: 'POST', token: tok, body: { kind } });
    // nothing to update: the server says so in place of a repair
    return !r.repair && r.message ? { text: refusalText(r.message, lang) } : 'repairSent';
  });
  const showBackups = () => {
    if (backups) return setBackups(null);
    void run(async (tok) => { setBackups((await apiFetch<{ backups?: Backup[] }>('/v1/computer/backups', { token: tok })).backups ?? []); }, false);
  };
  const pick = (plan: string) => {
    const sub = data?.account.subscription;
    const live = !!sub && !['expired', 'cancelled'].includes(sub.status);
    void run(async (tok) => {
      if (live) {
        setPreview({ plan, interval, data: await apiFetch<PlanPreview>('/v1/billing/change-plan/preview', { method: 'POST', token: tok, body: { plan, interval } }) });
        return;
      }
      const r = await apiFetch<{ checkoutUrl: string }>('/v1/billing/checkout', { method: 'POST', token: tok, body: { plan, interval } });
      window.open(r.checkoutUrl, '_blank', 'noopener,noreferrer');
      return 'checkout';
    }, false);
  };
  /** a payment page in a new tab; coming back from it reads the account again at once */
  const pay = (path: string) => void run(async (tok) => {
    const r = await apiFetch<{ checkoutUrl: string }>(path, { method: 'POST', token: tok });
    window.open(r.checkoutUrl, '_blank', 'noopener,noreferrer');
    readAt.current = 0;
    return 'checkout';
  }, false);
  const confirmChange = () => preview && run(async (tok) => {
    await apiFetch('/v1/billing/change-plan', { method: 'POST', token: tok, body: { plan: preview.plan, interval: preview.interval } });
    setPreview(null);
    return preview.data.when === 'scheduled' ? 'changeSet' : 'changed';
  });
  const renewal = (cancel: boolean) => run(async (tok) => {
    await apiFetch('/v1/billing/subscription', { method: 'POST', token: tok, body: { cancelAtPeriodEnd: cancel } });
    return cancel ? 'cancelled' : 'kept';
  });
  const save = (name: string, phone: string) => run(async (tok) => {
    await apiFetch('/v1/account/profile', { method: 'PATCH', token: tok, body: { name, phone: phone || null } });
    return 'saved';
  });

  const sub = data?.account.subscription;
  return (
    <>
      <Header lang={lang} path="/account/" mine={!!token} />
      <main id="main" className="acct">
        <div className="wrap">
          {!booting && !token ? <SignIn lang={lang} onToken={enter} /> : !data ? (
            <div className="opening" role="status">
              <h1 className="sr">{say(lang, 'title')}</h1>
              <Mark eyes={booting || loading ? 'end' : 'closed'} />
              <p>{say(lang, booting || loading ? 'opening' : 'failed')}</p>
              {booting || loading ? null : <button type="button" className="btn" onClick={() => token && void refresh(token)}>{say(lang, 'retry')}</button>}
            </div>
          ) : (
            <div className="acct-grid">
              <Side lang={lang} account={data.account} part={part} onPart={go} onSignOut={() => void signOut()} />
              <div className="view">
                {note ? <div className={note.ok ? 'alert alert-ok' : 'alert alert-err'} role="status">{note.text}</div> : null}
                <VerifyEmail
                  key={data.account.id}
                  lang={lang}
                  token={token!}
                  account={data.account}
                  onVerified={(fresh) => { enter(fresh ?? token!); setNote({ ok: true, text: EMAIL_WORDS[lang].said.verified }); }}
                  onEnded={() => void refresh(token!)}
                />
                {part === 'overview' ? <OverviewView lang={lang} data={data} voice={voice} photos={photos} faces={faces} backups={backups} busy={busy} heading={heading} onPart={go} onStart={() => void start()} onRepair={(k) => void repair(k)} onBackups={showBackups} />
                  : part === 'plan' ? <PlanView code={<DiscountCode lang={lang} token={token!} />} lang={lang} sub={sub} voice={voice} photos={photos} faces={faces} interval={interval} preview={preview} busy={busy} heading={heading} onInterval={(i) => { setInterval(i); setPreview(null); }} onPick={pick} onConfirm={() => void confirmChange()} onBack={() => setPreview(null)} onRenewal={(c) => void renewal(c)} onOwed={() => pay('/v1/billing/pay')} onBuy={(x) => pay(`/v1/${x}/checkout`)} />
                    : part === 'billing' ? <PaymentsView lang={lang} payments={payments} heading={heading} />
                      : part === 'support' ? <SupportView lang={lang} token={token!} heading={heading} />
                        : <><ProfileView lang={lang} account={data.account} busy={busy} heading={heading} onSave={(n, p) => void save(n, p)} />{data.account.emailVerified === false ? null : <ChangeEmail lang={lang} token={token!} email={data.account.email} />}</>}
              </div>
            </div>
          )}
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}
