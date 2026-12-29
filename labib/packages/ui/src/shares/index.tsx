/**
 * Settings › Shared pages: the links bots shared on a cloud computer (labib/packages/share), each with its title, its
 * bot, when it was shared and when it expires, how often it was opened, Copy link and Revoke. The window gives the
 * settings parts it draws with (`SharesKit`) and how it reaches the computer (`SharesBridge`), as Labib's chat channels
 * do; the computer decides which links the caller sees (all for the person, a team member their own bots').
 */
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { getLocale, t, tn } from '@appubot/chat-core';
import type { SharedPage } from '@appubot/protocol';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface SharesKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; anchor?: string; children: ReactNode }>;
  Button: ComponentType<any>;
  icons: { copy: any; revoke: any };
  row: string;
  rowTitle: string;
  rowDescription: string;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface SharesBridge {
  /** the links the computer shows this caller; throws `{ code: 'unavailable' }` on a computer without them */
  list(): Promise<SharedPage[]>;
  /** true once revoked */
  revoke(id: string): Promise<boolean>;
  copy(text: string): void | Promise<void>;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
}

type Shown = { kind: 'loading' } | { kind: 'unavailable' } | { kind: 'failed' } | { kind: 'ready'; items: SharedPage[] };

/** a date as the person reads it, Latin digits and the Gregorian calendar in Arabic too */
export function shareDate(ms: number, lang: string = getLocale()): string {
  return new Date(ms).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** how often it was opened, in the person's language */
export const viewsText = (n: number): string => (n === 0 ? t('labib.shares.views_zero') : tn('labib.shares.views', n));

function ShareRow({ kit, share, onCopy, onRevoke, copied }: { kit: SharesKit; share: SharedPage; onCopy: () => void; onRevoke: () => void; copied: boolean }) {
  const { Button } = kit;
  const meta = [
    // LABIB: what the link shares, in plain words (a page a bot showed, or an agent the person shared)
    t(`labib.shares.kind.${share.kind ?? 'page'}`),
    // a dashboard is the person's, not one agent's
    ...(share.kind === 'dashboard' ? [] : [t('labib.shares.by', { name: share.botName ?? t('labib.shares.aBot') })]),
    ...(share.password ? [t('labib.shares.protected')] : []),
    t('labib.shares.created', { date: shareDate(share.createdAt) }),
    t('labib.shares.expires', { date: shareDate(share.expiresAt) }),
    viewsText(share.views),
  ];
  return (
    <div className={kit.row} data-share={share.id}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0 flex-1 space-y-1 text-start">
          <h3 className={`${kit.rowTitle} truncate`}><bdi>{share.title}</bdi></h3>
          <p className={kit.rowDescription}>{meta.map((m, i) => <span key={i}>{i ? ' · ' : ''}<bdi>{m}</bdi></span>)}</p>
          <p className="truncate font-mono text-[12px] text-muted" dir="ltr" title={share.url}>{share.url}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="outline" icon={kit.icons.copy} onClick={onCopy}>{copied ? t('labib.shares.copied') : t('labib.shares.copy')}</Button>
          <Button size="sm" variant="danger" icon={kit.icons.revoke} onClick={onRevoke}>{t('labib.shares.revoke')}</Button>
        </div>
      </div>
    </div>
  );
}

export function SharesSettings({ kit, bridge, initial }: { kit: SharesKit; bridge: SharesBridge; initial?: SharedPage[] }) {
  const [shown, setShown] = useState<Shown>(initial ? { kind: 'ready', items: initial } : { kind: 'loading' });
  const [copied, setCopied] = useState<string | null>(null);
  const load = useCallback(() => {
    bridge.list().then(
      (items) => setShown({ kind: 'ready', items }),
      (e: { code?: string }) => setShown({ kind: e?.code === 'unavailable' ? 'unavailable' : 'failed' }),
    );
  }, [bridge]);
  useEffect(() => { if (!initial) load(); }, [load, initial]);

  const revoke = (s: SharedPage) => bridge.confirm({
    title: t('labib.shares.revokeTitle', { title: s.title }),
    body: t(s.kind === 'agent' ? 'labib.shares.revokeBodyAgent' : s.kind === 'dashboard' ? 'labib.shares.revokeBodyDashboard' : 'labib.shares.revokeBody'),
    confirmLabel: t('labib.shares.revokeConfirm'),
    danger: true,
    onConfirm: async () => {
      if (await bridge.revoke(s.id)) setShown((v) => (v.kind === 'ready' ? { kind: 'ready', items: v.items.filter((x) => x.id !== s.id) } : v));
      else load();
    },
  });
  const copy = (s: SharedPage) => { void bridge.copy(s.url); setCopied(s.id); setTimeout(() => setCopied((c) => (c === s.id ? null : c)), 1600); };

  const { SettingsGroup } = kit;
  const note = (text: string) => <p className={`${kit.row} ${kit.rowDescription}`}>{text}</p>;
  return (
    <SettingsGroup title={t('labib.shares.title')} anchor="Shared pages" description={t('labib.shares.intro')}>
      {shown.kind === 'loading' ? note(t('labib.shares.loading'))
        : shown.kind === 'unavailable' ? note(t('labib.shares.unavailable'))
          : shown.kind === 'failed' ? note(t('labib.shares.failedToLoad'))
            : shown.items.length === 0 ? note(t('labib.shares.empty'))
              : shown.items.map((s) => <ShareRow key={s.id} kit={kit} share={s} copied={copied === s.id} onCopy={() => copy(s)} onRevoke={() => revoke(s)} />)}
    </SettingsGroup>
  );
}

/** the preview's links (dev/mockHandlers.ts): three bots' pages, one opened often, one about to expire */
export function previewShares(now = Date.now(), base = 'https://c7k2m9q4x1za.c.labib.bot'): SharedPage[] {
  const day = 24 * 60 * 60 * 1000;
  return [
    { id: 'shr_q3report', kind: 'page', title: 'Q3 sales by region', url: `${base}/p/4fN2kQ8xV1pLr7TzYc3HwB9sMdE6aJu0gK5oPnXiRtA`, botId: 'bot_ledger', botName: 'Ledger', password: true, bytes: 48_210, views: 12, createdAt: now - 2 * day, expiresAt: now + 28 * day },
    { id: 'shr_tripplan', kind: 'page', title: 'رحلة العلا: الخطة', url: `${base}/p/Zb7Yt2Qw9Lm4Xc8Vn1Ps6Rk3Ja5Hd0Gf_Ue-TiOoWq`, botId: 'bot_appu', botName: 'Appu', bytes: 15_904, views: 1, createdAt: now - 6 * day, expiresAt: now + day },
    { id: 'shr_ledger', kind: 'agent', title: 'Ledger', url: `${base}/p/Lg4Kd7Pq2Ws9Xe1Rt6Yu3Io8Pa5Sd0Fg_Hj-KlZxCv`, botId: 'bot_ledger', botName: 'Ledger', bytes: 1_830, views: 4, createdAt: now - day, expiresAt: now + 29 * day },
    { id: 'shr_menu', kind: 'page', title: 'Café menu mockup', url: `${base}/p/Mx3Nc5Bv7Lk9Jh1Gf2Ds4Aq6Wz8Ep0Ry_Tu-IoPlKj`, botId: 'bot_studio', botName: 'Studio', bytes: 210_000, views: 0, createdAt: now - 3 * 60 * 60 * 1000, expiresAt: now + 7 * day },
  ];
}

export { SHARES_AR, SHARES_EN } from './strings';
