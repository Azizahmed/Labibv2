/**
 * LABIB: Share page and Share dashboard (feedback 2026-12-29 #3, #5), one window for both, opened from their menus. A new
 * link: a password if the person wants one, how long it works, then the link with Copy. One shared already: its link, its
 * password (set, changed, taken away; never shown, since the computer keeps only its hash) and Stop sharing.
 *
 * Links are a cloud computer's: on this computer alone the window says so, with a way to the plans. A cloud computer from
 * before passwords drops a password without a word, so it is never offered one (`shares.list` `passwords`), and a new link
 * that comes back unprotected is stopped at once instead of being handed over.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { SHARE_LIMITS, inSharedDashboard, type DashboardBoard, type DashboardCard, type FileAttachment, type MethodResult, type SharedPage } from '@appubot/protocol';
import { fileTitle } from '@appubot/chat-core';
import { shareDate, viewsText } from '@labib/ui/shares';
import { iso } from '@labib/ui/appWords';
import { AlertTriangle, Copy, Globe, Info, Link, Lock } from '../../components/ui/icons';
import { Button, Dialog, Field, Icon, Input, Select, Spinner, Switch } from '../../components/ui';
import { confirm } from '../../lib/actions';
import { GatewayError, errorMessage, rpc } from '../../lib/gateway';
import { useT } from '../../lib/i18n';
import { isSideView, pushToast, ui } from '../../lib/store';
import { useCloudOfferEligible } from '../cloud/cloudOffer';
import { useCloudLink } from '../cloud/cloudClient';

export type ShareTarget = { kind: 'page'; file: FileAttachment } | { kind: 'dashboard'; board: DashboardBoard; cards: readonly DashboardCard[] };

export const useShareLink = create<{ target: ShareTarget | null }>()(() => ({ target: null }));
export const openShareLink = (target: ShareTarget): void => useShareLink.setState({ target });

const DAYS = [7, SHARE_LIMITS.daysDefault, SHARE_LIMITS.daysMax] as const;

const targetId = (x: ShareTarget): string => (x.kind === 'page' ? x.file.id : x.board.id);
const targetName = (x: ShareTarget): string => (x.kind === 'page' ? fileTitle(x.file) : x.board.name);
const isOf = (s: SharedPage, x: ShareTarget): boolean => (x.kind === 'page' ? s.pageId === x.file.id : s.boardId === x.board.id);
/** long enough once the spaces around it are gone, as the computer counts it */
export const passwordFits = (s: string): boolean => { const n = s.normalize('NFKC').trim().length; return n >= SHARE_LIMITS.passwordMin && n <= SHARE_LIMITS.passwordMax; };

type State =
  | { at: 'loading' } | { at: 'noCloud' } | { at: 'old' } | { at: 'failed' }
  /** `passwords`: this computer can protect a link */
  | { at: 'new'; passwords: boolean }
  | { at: 'live'; share: SharedPage; passwords: boolean; fresh?: boolean };

export function ShareLinkDialog() {
  const t = useT();
  const target = useShareLink((s) => s.target);
  // the words stay while the window closes
  const last = useRef<ShareTarget | null>(null);
  if (target) last.current = target;
  const x = target ?? last.current;
  const close = () => useShareLink.setState({ target: null });
  if (!x) return null;
  return (
    <Dialog open={!!target} onClose={close} size="md" title={t(`labib.share.${x.kind}.title`, { name: iso(targetName(x)) })}>
      <Body key={`${x.kind}:${targetId(x)}`} target={x} open={!!target} onClose={close} />
    </Dialog>
  );
}

function Note({ children, tone }: { children: ReactNode; tone?: 'danger' }) {
  return (
    <div role={tone === 'danger' ? 'alert' : undefined} className={tone === 'danger' ? 'flex gap-2 text-copy text-danger' : 'flex gap-2 text-note leading-normal text-muted'}>
      <Icon icon={tone === 'danger' ? AlertTriangle : Info} size={14} className="mt-0.5 shrink-0" />
      <span dir="auto" className="min-w-0">{children}</span>
    </div>
  );
}

function Body({ target, open, onClose }: { target: ShareTarget; open: boolean; onClose: () => void }) {
  const t = useT();
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  const canBuy = useCloudOfferEligible();
  const [state, setState] = useState<State>({ at: 'loading' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState('');
  const [days, setDays] = useState<number>(SHARE_LIMITS.daysDefault);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    setFailed(''); setProtect(false); setPassword('');
    if (!onCloud) { setState({ at: 'noCloud' }); return; }
    let alive = true;
    setState({ at: 'loading' });
    // a cloud computer left to rest wakes with the click that opened this window: wait for it, not an error
    const listed = async (left: number): Promise<MethodResult<'shares.list'>> => {
      try { return await rpc('shares.list', {}); } catch (e) {
        if (!alive || !left || !(e instanceof GatewayError) || e.code !== 'not_connected') throw e;
        await new Promise((r) => setTimeout(r, 500));
        return listed(left - 1);
      }
    };
    listed(40).then(
      (r) => {
        if (!alive) return;
        const passwords = r.passwords === true;
        const share = r.items.find((s) => isOf(s, target));
        setState(share ? { at: 'live', share, passwords } : target.kind === 'dashboard' && !passwords ? { at: 'old' } : { at: 'new', passwords });
      },
      (e) => { if (alive) setState({ at: e instanceof GatewayError && e.code === 'unavailable' ? 'noCloud' : 'failed' }); },
    );
    return () => { alive = false; };
  }, [open, onCloud, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (act: () => Promise<void>) => {
    setBusy(true); setFailed('');
    try { await act(); } catch (e) { setFailed(errorMessage(e) || t('labib.share.failed')); } finally { setBusy(false); }
  };
  const make = () => run(async () => {
    const o = { days, ...(protect ? { password } : {}) };
    const share = target.kind === 'page' ? await rpc('shares.createPage', { pageId: target.file.id, ...o }) : await rpc('shares.createDashboard', { boardId: target.board.id, ...o });
    if (protect && !share.password) {
      await rpc('shares.revoke', { id: share.id });
      setState({ at: 'new', passwords: false });
      setProtect(false);
      setFailed(t('labib.share.noPasswords'));
      return;
    }
    setPassword(''); setProtect(false);
    setState({ at: 'live', share, passwords: state.at === 'new' && state.passwords, fresh: true });
  });
  const keepPassword = (next: string | null) => run(async () => {
    if (state.at !== 'live') return;
    const share = await rpc('shares.setPassword', { id: state.share.id, password: next });
    setPassword(''); setProtect(false);
    setState({ ...state, share });
    pushToast({ level: 'success', title: t(next === null ? 'labib.share.passwordOff' : 'labib.share.passwordSaved') });
  });
  const stop = (share: SharedPage) => {
    onClose();
    confirm({
      title: t('labib.share.stopTitle', { name: iso(targetName(target)) }), body: t(`labib.share.${target.kind}.stopBody`), confirmLabel: t('labib.share.stop'), danger: true,
      onConfirm: async () => {
        try { await rpc('shares.revoke', { id: share.id }); pushToast({ level: 'success', title: t('labib.share.stopped') }); }
        catch (e) { pushToast({ level: 'error', title: t('labib.shares.revokeFailed'), body: errorMessage(e) }); }
      },
    });
  };

  const problem = failed ? <Note tone="danger">{failed}</Note> : null;
  const out = target.kind === 'dashboard' ? target.cards.filter((c) => !inSharedDashboard(c)) : [];
  const outNote = out.length ? <Note>{t('labib.share.dashboard.leftOut', { names: out.map((c) => iso(c.title)).join(t('labib.share.comma')) })}</Note> : null;
  const passwordField = (
    <Field label={t('labib.share.password')} hint={t('labib.share.passwordHint', { n: SHARE_LIMITS.passwordMin })}>
      {/* seen as it is typed: it is made up here to be sent to someone, and isn't shown again */}
      <Input type="text" dir="auto" autoFocus autoComplete="off" spellCheck={false} maxLength={SHARE_LIMITS.passwordMax} value={password} onChange={(e) => setPassword(e.target.value)} />
    </Field>
  );

  if (state.at === 'loading') return <div className="flex items-center gap-2 py-2 text-copy text-muted"><Spinner size={14} />{t('labib.share.loading')}</div>;
  if (state.at === 'failed') {
    return (
      <div className="flex flex-col items-start gap-3">
        <Note tone="danger">{t('labib.shares.failedToLoad')}</Note>
        <Button size="sm" variant="outline" onClick={() => setTick((n) => n + 1)}>{t('labib.share.again')}</Button>
      </div>
    );
  }
  if (state.at === 'old') return <Note>{t('labib.share.dashboard.old')}</Note>;
  if (state.at === 'noCloud') {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-copy leading-relaxed text-fg-2">{t(canBuy ? `labib.share.${target.kind}.noCloud` : `labib.share.${target.kind}.elsewhere`)}</p>
        {canBuy && !isSideView() ? <div className="flex justify-end"><Button size="sm" variant="primary" onClick={() => { onClose(); ui.openSettings('billing'); }}>{t('labib.cloudPromo.seePlans')}</Button></div> : null}
      </div>
    );
  }

  if (state.at === 'new') {
    return (
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!busy && (!protect || passwordFits(password))) void make(); }}>
        <p className="text-copy leading-relaxed text-fg-2">{t(`labib.share.${target.kind}.what`)}</p>
        {state.passwords ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-4">
              <span className="text-ui font-semibold text-fg">{t('labib.share.protect')}</span>
              <Switch checked={protect} disabled={busy} label={t('labib.share.protect')} onChange={setProtect} />
            </div>
            {protect ? passwordField : null}
          </div>
        ) : null}
        <Field label={t('labib.share.until')}>
          <Select value={days} disabled={busy} onChange={(e) => setDays(Number(e.target.value))}>
            {DAYS.map((d) => <option key={d} value={d}>{t(`labib.share.days.${d}`, { date: shareDate(Date.now() + d * 86_400_000) })}</option>)}
          </Select>
        </Field>
        {outNote}
        {problem}
        <div className="flex justify-end">
          <Button type="submit" size="sm" variant="primary" icon={Link} loading={busy} disabled={busy || (protect && !passwordFits(password))}>{t('labib.share.make')}</Button>
        </div>
      </form>
    );
  }

  const { share } = state;
  return (
    <div className="flex flex-col gap-4">
      <CopyRow url={share.url} autoFocus={state.fresh} />
      <p className="flex items-center gap-2 text-note text-muted">
        <Icon icon={share.password ? Lock : Globe} size={14} className="shrink-0" />
        <span>{t(share.password ? 'labib.share.liveProtected' : 'labib.share.liveOpen', { date: iso(shareDate(share.expiresAt)) })}{' · '}{viewsText(share.views)}</span>
      </p>
      {state.passwords ? (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!busy && passwordFits(password)) void keepPassword(password); }}>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ui font-semibold text-fg">{t('labib.share.protect')}</span>
            <span className="flex items-center gap-2">
              {share.password && !protect ? <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => setProtect(true)}>{t('labib.share.changePassword')}</Button> : null}
              <Switch
                checked={!!share.password || protect} disabled={busy} label={t('labib.share.protect')}
                onChange={(on) => { if (on) setProtect(true); else if (share.password) void keepPassword(null); else { setProtect(false); setPassword(''); } }}
              />
            </span>
          </div>
          {protect ? (
            <>
              {passwordField}
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setProtect(false); setPassword(''); }}>{t('common.cancel')}</Button>
                <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={busy || !passwordFits(password)}>{t('labib.share.savePassword')}</Button>
              </div>
            </>
          ) : null}
        </form>
      ) : null}
      {target.kind === 'dashboard' ? <Note>{t('labib.share.dashboard.live')}</Note> : null}
      {outNote}
      {problem}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" className="text-danger" disabled={busy} onClick={() => stop(share)}>{t('labib.share.stop')}</Button>
        <Button size="sm" variant="primary" onClick={onClose}>{t('labib.agentShare.done')}</Button>
      </div>
    </div>
  );
}

function CopyRow({ url, autoFocus }: { url: string; autoFocus?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => pushToast({ level: 'error', title: t('labib.share.copyFailed') }));
  };
  return (
    <div className="flex items-center gap-2">
      <input readOnly value={url} dir="ltr" autoFocus={autoFocus} onFocus={(e) => e.currentTarget.select()} aria-label={t('labib.share.link')} className="min-w-0 flex-1 rounded-control border border-fg/15 bg-fg/[.03] px-2.5 py-1.5 font-mono text-[12px] text-fg outline-none focus-visible:border-[var(--ab-ring)]" />
      <Button size="sm" variant="outline" icon={Copy} onClick={copy}>{copied ? t('labib.shares.copied') : t('labib.shares.copy')}</Button>
    </div>
  );
}
