/**
 * LABIB: one Labib on the person's computers (docs/SYNC-PLAN.md, Phase 5), as this window shows it. Once this computer and
 * the person's own cloud computer are copies of one Labib, there are no two sets of agents to switch, move or copy
 * between: the window stays on this computer, and says where the agents run now. The cloud computer still opens from
 * Settings › Account (its agents sign in there, its screen is there), and with "Only in the cloud" the window is on it as
 * before. Teams' computers are other people's too, and stay as they were.
 *
 * The truth is this computer's core (`sync.status`), whichever computer is on screen. Once the account's Labib has a home
 * (docs/HOME-DESIGN.md) the rules of homeView.ts lead.
 */
import type { SyncStatus } from '@appubot/protocol';
import { iso } from '@labib/ui/appWords';
import { t } from '../../lib/i18n';
import { localGateway, type GatewayLike } from '../../lib/gateway';
import { cloudOnlyNow, useCloudOnly } from './cloudOnly';
import { useSync } from './syncStore';

export { useSync };

const take = (status: SyncStatus | null | undefined): void => { if (status) useSync.setState({ status }); };

/** The status now, asked for when it isn't known yet (a launch). */
export async function syncStatusNow(): Promise<SyncStatus | null> {
  if (!useSync.getState().status) await localGateway().call('sync.status', {}).then(take, () => undefined);
  return useSync.getState().status;
}

/** Follows this computer's status from its own gateway. Mount once, after the gateway is up. */
export function watchSync(): () => void {
  let mac: GatewayLike;
  try { mac = localGateway(); } catch { return () => undefined; }
  const read = () => void mac.call('sync.status', {}).then(take, () => undefined);
  const off = mac.onAny((event, payload) => {
    if (event === 'sync.updated') take(payload as SyncStatus);
    else if ((event as string) === 'hello') read();
  });
  read();
  return off;
}

/**
 * The person's own cloud computer is this one's copy, and the window stays here: it is no place to switch, move or copy to.
 * Not while the home is the cloud: the window is there then.
 */
export const sameAsHere = (status: SyncStatus | null, onlyInCloud: boolean): boolean => !!status?.one && !onlyInCloud && status.home?.where !== 'cloud';
export const sameAsHereNow = (): boolean => sameAsHere(useSync.getState().status, cloudOnlyNow().inEffect);
export function useSameAsHere(): boolean {
  const status = useSync((s) => s.status);
  return sameAsHere(status, useCloudOnly().inEffect);
}

/** Where the agents run now, in a line; '' while it isn't known or there is only this computer's Labib. */
export function runsWords(status: SyncStatus | null): string {
  // the home, when there is one, is the word on it
  const runs = status?.home ?? status?.runs;
  if (!status?.one || !runs) return '';
  const { where, here, name } = runs;
  if (here) return t('labib.app.one.here');
  if (where === 'cloud') return t('labib.app.one.cloud');
  return name ? t('labib.app.one.other', { name: iso(name) }) : t('labib.app.one.otherComputer');
}
