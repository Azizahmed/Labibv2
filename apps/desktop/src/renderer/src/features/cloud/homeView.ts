/**
 * LABIB: the home (docs/HOME-DESIGN.md, "The window"): where the window goes, what it may only read, and which line shows.
 * Pure rules over `sync.status` and the account view; `home.ts` has the hooks and HomeNotices.tsx what follows from them.
 * The person makes no choice about any of it and reads no technical word.
 */
import { canWork, cloudPhase, hasComputer, bytes } from '@appubot/chat-core';
import { dateWords } from '@labib/ui/accountPages';
import type { Bot, CloudAccountView, CloudCatalogPlan, Provider, StorageSummary, SyncStatus } from '@appubot/protocol';
import { iso } from '@labib/ui/appWords';
import { machineParams, t, tn } from '../../lib/i18n';
import type { ComputerId } from '../../lib/gateway';

/** Labib works in the person's own cloud computer and their plan works: the window belongs there */
export function homeInCloud(status: SyncStatus | null, view: CloudAccountView | null | undefined): boolean {
  return status?.home?.where === 'cloud' && !!view?.signedIn && hasComputer(view) && canWork(cloudPhase(view));
}

/** this computer's own data is on screen and Labib works elsewhere: to read, nothing to send (the core refuses too) */
export function copyOnly(status: SyncStatus | null, computer: ComputerId): boolean {
  return computer === 'local' && status?.home?.here === false;
}

/** The cloud computer on screen doesn't answer (the caller waits the app's quiet time first, lib/connectionQuiet.ts). */
export function cloudOutOfReach(link: { conn: string; ready: boolean; error?: string }): boolean {
  if (link.conn === 'reconnecting' || link.conn === 'connecting' || link.conn === 'unauthorized' || link.conn === 'incompatible') return true;
  // closed on purpose while nobody looks (cloudHold.ts) is not out of reach
  return link.conn === 'closed' && (!link.ready || !!link.error);
}

/* ---------- the window follows the home ---------- */

export interface HomeSeen { cloud: boolean; where?: 'cloud' | 'computer' }
export const seenHome = (status: SyncStatus | null, view: CloudAccountView | null | undefined): HomeSeen =>
  ({ cloud: homeInCloud(status, view), ...(status?.home ? { where: status.home.where } : {}) });

/**
 * Where the window goes by itself when the home changes under it; null: it stays. To the cloud when the home gets there
 * (or is found to be there), back when it comes back to a computer. A team's computer on screen is left alone.
 */
export function homeFollow(before: HomeSeen | null, now: HomeSeen, link: { computer: ComputerId; team?: string }): ComputerId | null {
  if (now.cloud && !before?.cloud) return link.computer === 'local' ? 'cloud' : null;
  if (before?.where === 'cloud' && now.where === 'computer') return link.computer === 'cloud' && !link.team ? 'local' : null;
  return null;
}

/** Settings › Account's one line: where Labib works, and when the last daily copy came here; '' while it never moved. */
export function homeAccountLine(status: SyncStatus | null, planWorks = true): string {
  const home = status?.home;
  if (!home) return '';
  const mac = machineParams();
  if (home.where === 'cloud') {
    // the plan stopped: it works nowhere until everything is back here
    if (!planWorks) return t('labib.app.home.back', mac);
    return status!.lastAt ? t('labib.acct.home.cloudCopied', { ...mac, date: dateWords(status!.lastAt) }) : t('labib.acct.home.cloud', mac);
  }
  if (home.here) return t('labib.acct.home.here', mac);
  return home.name ? t('labib.acct.home.other', { ...mac, name: iso(home.name) }) : t('labib.acct.home.otherUnnamed', mac);
}

/** what is said when something would start here and can't: Labib is on its way, or works elsewhere */
export const refusedLine = (status: SyncStatus | null): string =>
  t(status?.move && status.move.step !== 'ask' ? 'labib.app.home.refusedMoving' : 'labib.app.home.refused');

/* ---------- a move, as one line ---------- */

export interface MoveLine {
  text: string;
  /** under it: what it means (the question) */
  more?: string;
  /** the one thing to press; `ask` is yes / not now */
  action?: 'retry' | 'ask' | 'plans';
}

/** The quiet line a move shows, or null. `failedLong`: it has failed for a while; `notNow`: the person said later. */
export function moveLine(status: SyncStatus | null, o: { failedLong?: boolean; notNow?: boolean } = {}): MoveLine | null {
  const m = status?.move;
  if (!m) return null;
  const up = m.to === 'cloud';
  const mac = machineParams();
  const going = (): MoveLine => ({ text: up ? t('labib.app.home.up') : t('labib.app.home.back', mac) });
  switch (m.step) {
    case 'ask': {
      if (o.notNow) return null;
      const name = status?.home?.name;
      return {
        text: t('labib.app.home.ask', mac),
        more: name ? t('labib.app.home.askLine', { name: iso(name) }) : t('labib.app.home.askLineOther'),
        action: 'ask',
      };
    }
    case 'room': {
      const size = iso(bytes(m.needs ?? 0));
      return up
        ? { text: t('labib.app.home.roomUp', { ...mac, size }), action: 'plans' }
        : { text: t('labib.app.home.roomBack', { ...mac, size }), action: 'retry' };
    }
    case 'failed':
      // tried again by itself: said only when it has gone on failing
      return o.failedLong ? { text: up ? t('labib.app.home.failedUp', mac) : t('labib.app.home.failedBack'), action: 'retry' } : going();
    case 'waiting':
      return up ? { text: t('labib.app.home.upWaiting') } : going();
    case 'checking':
      return { text: up ? t('labib.app.home.upChecking') : t('labib.app.home.backChecking', mac) };
    case 'copying': {
      if (m.part === undefined) return going();
      const percent = iso(`${Math.floor(m.part * 100)}%`);
      return { text: up ? t('labib.app.home.upPart', { percent }) : t('labib.app.home.backPart', { ...mac, percent }) };
    }
  }
}

/* ---------- a move that ended: one card, once ---------- */

export interface HomeMemo {
  /** where the home was when last heard; `none`: it had never moved */
  home: 'cloud' | 'computer' | 'none';
  /** a move seen under way */
  moving?: 'cloud' | 'computer';
  /** the card still to be read: the move that ended */
  card?: 'cloud' | 'computer';
}

/** What to remember after hearing `status` (kept over a restart: a move may end while Labib is shut). */
export function homeMemo(before: HomeMemo | null, status: SyncStatus): HomeMemo | null {
  if (!status.on) return before;
  const home = status.home?.where ?? 'none';
  const moving = status.move && status.move.step !== 'ask' ? status.move.to : undefined;
  // under way: what was is kept as it was, to tell the end by
  if (moving) return { home: before?.home ?? home, moving };
  let card = before?.card;
  if (before && !status.move) {
    if (home === 'cloud' && (before.moving === 'cloud' || before.home !== 'cloud')) card = 'cloud';
    else if (home === 'computer' && status.home?.here && (before.moving === 'computer' || before.home === 'cloud')) card = 'computer';
  }
  // a card that no longer is true goes
  if (card && card !== home) card = undefined;
  return { home, ...(card ? { card } : {}) };
}

/** Whether any agent there waits for a sign-in to its AI account. */
export function needsSignIn(bots: readonly Pick<Bot, 'providerId'>[], providers: readonly Pick<Provider, 'id' | 'auth' | 'authStatus'>[]): boolean {
  return bots.some((b) => {
    const p = providers.find((x) => x.id === b.providerId);
    return !!p && (p.auth?.state === 'logged_out' || p.authStatus === 'needs_auth');
  });
}

/* ---------- files too big to copy ---------- */

/**
 * The lines about them, each with its files' names for who asks and how many more there are than named: those on this
 * computer, and those only the cloud has. `kept`: the cloud computer is over and still there to download from.
 */
export function tooBigWords(status: SyncStatus | null, kept = false): { text: string; names: string[]; more: string }[] {
  const big = status?.tooBig;
  if (!big?.count) return [];
  const say = (key: string, count: number, names: string[]) => (count > 0 ? [{
    text: tn(key, count, { ...machineParams(), size: iso(bytes(big.limit)) }),
    names,
    more: names.length && count > names.length ? t('labib.app.home.bigMore', { count: count - names.length }) : '',
  }] : []);
  const away = big.away ?? { count: 0, names: [] };
  // each name once: two files may have the same
  const others = [...away.names];
  const here = big.names.filter((n) => { const i = others.indexOf(n); if (i >= 0) others.splice(i, 1); return i < 0; });
  return [
    ...say('labib.app.home.bigFiles', big.count - away.count, here),
    // only in the cloud: to be downloaded while it is kept; once that is deleted there is nothing to say
    ...(kept ? say('labib.app.home.bigLeft', away.count, away.names) : status?.home?.where === 'computer' ? [] : say('labib.app.home.bigCloud', away.count, away.names)),
  ];
}

/** the line of those that are only in a cloud computer that will be deleted; '' when there are none */
export function tooBigLeft(status: SyncStatus | null, kept: boolean): string {
  return kept && status?.tooBig?.away?.count ? tooBigWords(status, kept).at(-1)!.text : '';
}

/* ---------- before paying: does this computer's data fit? ---------- */

/** What of this computer goes to the cloud: the agents' folders, the chats and their files (not logs, voice models or caches). */
export function dataBytes(s: StorageSummary): number {
  return s.items.filter((i) => i.id === 'files' || i.id === 'agents').reduce((n, i) => n + i.bytes, 0) + (s.threads?.bytes ?? 0);
}

/**
 * For each plan too small for `size`, the line its card says: how much there is, and the smallest plan that holds it (in
 * the words `name` gives a plan).
 */
export function planFitWords(size: number, plans: readonly Pick<CloudCatalogPlan, 'id' | 'name' | 'shape'>[], name: (p: Pick<CloudCatalogPlan, 'id' | 'name'>) => string): Record<string, string> {
  const room = (p: Pick<CloudCatalogPlan, 'shape'>) => p.shape.disk * 2 ** 30;
  const fits = [...plans].sort((a, b) => a.shape.disk - b.shape.disk).find((p) => room(p) >= size);
  const mac = machineParams();
  const out: Record<string, string> = {};
  for (const p of plans) {
    if (room(p) >= size) continue;
    out[p.id] = fits
      ? t('labib.app.home.tooBig', { ...mac, size: iso(bytes(size)), plan: iso(name(fits)) })
      : t('labib.app.home.tooBigAll', { ...mac, size: iso(bytes(size)) });
  }
  return out;
}
