/**
 * A browser asking to sign in to the person's account (Labib in Chrome, "Send to my Labib apps"), asked about over the
 * window: which browser, the code it shows, the time left, Approve and Refuse. The requests are this computer's own
 * (labib/packages/bridge `SignInHost`), whichever computer is on screen. Refuse has the first focus: a stray Enter lets
 * nobody in. Escape puts it aside; it then waits on the person's phone until it ends.
 */
import { useEffect, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import type { EventPayload, MethodParams, MethodResult } from '@appubot/protocol';
import { useLang } from '../lang';
import './signIn.css';

export type SignInItem = EventPayload<'signin.changed'>['items'][number];
type SignInMethod = 'signin.list' | 'signin.answer';
export interface SignInBridge {
  call<M extends SignInMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  onChanged(fn: (items: SignInItem[]) => void): () => void;
  /** `fn` runs each time this computer's gateway is connected */
  onReady?(fn: () => void): () => void;
}

/** "2:05"; empty once it ended */
export function timeLeft(expiresAt: number, now: number): string {
  const s = Math.ceil((expiresAt - now) / 1000);
  return s <= 0 ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface SignInCardProps { item: SignInItem; now: number; busy: boolean; failed: 'gone' | 'failed' | null; onAnswer(approve: boolean): void; onClose(): void }

export function SignInCard({ item, now, busy, failed, onAnswer, onClose }: SignInCardProps) {
  const connect = item.kind === 'connect';
  const left = timeLeft(item.expiresAt, now);
  const over = !left || failed === 'gone';
  const detail = [item.device.browser, item.device.os].filter(Boolean).join(' · ');
  return (
    <div className="lb-si" role="alertdialog" aria-modal="true" aria-labelledby="lb-si-title" aria-describedby="lb-si-body">
      <div>
        <h2 id="lb-si-title" className="lb-title">{t(connect ? 'labib.browserSignIn.titleConnect' : 'labib.browserSignIn.title')}</h2>
        <p id="lb-si-body">{t(connect ? 'labib.browserSignIn.bodyConnect' : 'labib.browserSignIn.body', { device: item.device.name })}</p>
        {detail ? <p className="lb-si-note"><bdi>{detail}</bdi></p> : null}
      </div>
      <div className="lb-si-code">
        <span className="lb-si-digits" aria-label={item.code.split('').join(' ')}>{`${item.code.slice(0, 3)} ${item.code.slice(3)}`}</span>
        <span className="lb-si-note">{t('labib.browserSignIn.code')}</span>
      </div>
      <p className="lb-si-note">{t('labib.browserSignIn.warn')} {t('labib.browserSignIn.adds')}</p>
      {failed || !left ? <p className="lb-si-bad" role="alert">{t(failed === 'failed' ? 'labib.browserSignIn.failed' : 'labib.browserSignIn.gone')}</p> : <p className="lb-si-note">{t('labib.browserSignIn.left', { time: left })}</p>}
      <div className="lb-si-row">
        {over ? <button type="button" onClick={onClose} autoFocus>{t('labib.browserSignIn.close')}</button> : (
          <>
            <button type="button" disabled={busy} onClick={() => onAnswer(false)} autoFocus>{t('labib.browserSignIn.refuse')}</button>
            <button type="button" className="lb-si-yes" disabled={busy} onClick={() => onAnswer(true)}>{t('labib.browserSignIn.approve')}</button>
          </>
        )}
      </div>
    </div>
  );
}

export function SignInRequests({ bridge }: { bridge: SignInBridge }) {
  useLang();
  const [items, setItems] = useState<SignInItem[]>([]);
  const [aside, setAside] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ id: string; why: 'gone' | 'failed' } | null>(null);
  // one that ended while its card was up stays up, saying so, until the person closes it
  const shown = useRef<SignInItem | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => { bridge.call('signin.list', {}).then((r) => { if (live) setItems(r.items); }, () => undefined); };
    const offs = [bridge.onChanged((x) => { if (live) setItems(x); }), bridge.onReady?.(load)];
    load();
    return () => { live = false; for (const off of offs) off?.(); };
  }, [bridge]);

  const item = items.find((r) => !aside.has(r.id)) ?? (shown.current && !aside.has(shown.current.id) && failed?.id === shown.current.id ? shown.current : null);
  shown.current = item;
  const id = item?.id;
  useEffect(() => {
    if (!id) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [id]);
  const close = () => { if (id) setAside((s) => new Set(s).add(id)); };
  useEffect(() => {
    if (!id) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  });

  if (!item) return null;
  const answer = (approve: boolean) => {
    setBusy(true);
    setFailed(null);
    bridge.call('signin.answer', { id: item.id, approve }).then(
      () => { setBusy(false); setAside((s) => new Set(s).add(item.id)); },
      (e: unknown) => { setBusy(false); setFailed({ id: item.id, why: (e as { code?: string } | null)?.code === 'not_found' ? 'gone' : 'failed' }); },
    );
  };
  return (
    <div className="lb-si-dim">
      <SignInCard key={item.id} item={item} now={now} busy={busy} failed={failed?.id === item.id ? failed.why : null} onAnswer={answer} onClose={close} />
    </div>
  );
}
