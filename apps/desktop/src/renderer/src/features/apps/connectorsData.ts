import { useEffect } from 'react';
import { create } from 'zustand';
import type { Connector, ConnectorBots, ConnectorSave, MethodName, MethodParams, MethodResult } from '@appubot/protocol';
import { toastCallError } from '../../lib/actions';
import { pushToast } from '../../lib/store';
import { reasonWords, refusalReason } from './connectorText';
import { GatewayError, activeComputer, gateway, onActiveComputer, rpc, type ComputerId } from '../../lib/gateway';
import { getLocale, t } from '@appubot/chat-core'; // LABIB: the failure titles in the interface's language
import { iso } from '@labib/ui/appWords';

/** LABIB: a failure's title: Arabic by its key, English as AppuBot wrote it */
const said = (key: string, en: string, params?: Record<string, string>): string => (getLocale() === 'ar' ? t(key, params) : en);

/*
 * Custom connectors (Settings › Apps): read when the page first shows them, kept current by `connectors.updated` while
 * it is open, and changed through `connectors.*`, which the computer's own window alone may call. They are the
 * on-screen computer's: its bots use them and its file keeps them. A computer whose AppuBot predates them, or that
 * keeps them from this window (a team member's), says so in place of the list.
 */

/** why the computer on screen shows no connectors: `older` predates them, `notAllowed` keeps them from this window */
export type ConnectorsUnavailable = 'older' | 'notAllowed';

interface ConnectorsState { list: Connector[]; encrypted: boolean; loaded: boolean; unavailable: ConnectorsUnavailable | null; on: ComputerId }

const empty = (on: ComputerId): ConnectorsState => ({ list: [], encrypted: true, loaded: false, unavailable: null, on });
export const useConnectorStore = create<ConnectorsState>(() => empty('local'));

function unavailableFrom(e: unknown): ConnectorsUnavailable | null {
  if (!(e instanceof GatewayError)) return null;
  if (e.code === 'unknown_method') return 'older';
  if (e.code === 'forbidden') return 'notAllowed';
  return null;
}

export async function reloadConnectors(): Promise<void> {
  const on = activeComputer();
  if (useConnectorStore.getState().on !== on) useConnectorStore.setState(empty(on));
  try {
    const r = await rpc('connectors.list', {});
    if (activeComputer() === on) useConnectorStore.setState({ list: r.connectors, encrypted: r.encrypted, loaded: true, unavailable: null, on });
  } catch (e) {
    const unavailable = unavailableFrom(e);
    if (!unavailable) return toastCallError(e, 'Could not read your connectors', on);
    if (activeComputer() === on) useConnectorStore.setState({ ...empty(on), loaded: true, unavailable });
  }
}

const put = (c: Connector | undefined): Connector | undefined => {
  if (c) useConnectorStore.setState((s) => ({ list: s.list.some((x) => x.id === c.id) ? s.list.map((x) => (x.id === c.id ? c : x)) : [...s.list, c] }));
  return c;
};

/** The connectors, read once and kept current while a screen shows them. */
export function useConnectors(): ConnectorsState {
  const state = useConnectorStore();
  useEffect(() => {
    let off = (): void => undefined;
    const watch = () => {
      off();
      const on = activeComputer();
      if (useConnectorStore.getState().on !== on) useConnectorStore.setState(empty(on));
      let g: ReturnType<typeof gateway>;
      try { g = gateway(); } catch { off = () => undefined; return; }
      // read now, or once the computer answers (Settings may open before it does)
      if (g.state === 'connected') void reloadConnectors();
      const offState = g.onState((s) => { if (s === 'connected') void reloadConnectors(); });
      const offAny = g.onAny((event, payload) => {
        if (event === 'connectors.updated') useConnectorStore.setState({ list: (payload as { connectors: Connector[] }).connectors, loaded: true, unavailable: null });
      });
      off = () => { offState(); offAny(); };
    };
    watch();
    const offComputer = onActiveComputer(watch);
    return () => { offComputer(); off(); };
  }, []);
  return state;
}

export function useConnector(id: string | undefined): Connector | undefined {
  return useConnectorStore((s) => s.list.find((c) => c.id === id));
}

/**
 * LABIB (#84): a `connectors.*` call with its failure as a toast: a refusal the core gave by its code (`data.reason`)
 * said in the interface's language, what the server said kept after it; any other failure as every call says it.
 */
async function call<M extends MethodName>(method: M, params: MethodParams<M>, opts: { errorTitle: string; timeoutMs?: number }): Promise<MethodResult<M> | undefined> {
  const on = activeComputer();
  try {
    return await rpc(method, params, opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : undefined);
  } catch (e) {
    const why = e instanceof GatewayError ? reasonWords(refusalReason(e.data)) : undefined;
    if (why && on === activeComputer()) pushToast({ title: opts.errorTitle, body: why.detail ? `${why.line} (${iso(why.detail)})` : why.line, level: 'error' });
    else if (!why) toastCallError(e, opts.errorTitle, on);
    return undefined;
  }
}

export const saveConnector = async (p: ConnectorSave, name = p.name): Promise<Connector | undefined> =>
  put(await call('connectors.save', p, { errorTitle: said('labib.ft.cn.saveFailed', `Could not save ${name}`, { name: iso(name) }), timeoutMs: 90_000 } /* LABIB */));
export const checkConnector = async (id: string): Promise<Connector | undefined> =>
  put(await call('connectors.check', { id }, { errorTitle: said('labib.ft.cn.checkFailed', 'Could not reach it'), timeoutMs: 90_000 } /* LABIB */));
export const setConnectorTool = async (id: string, tool: string, on: boolean): Promise<Connector | undefined> =>
  put(await call('connectors.setTool', { id, tool, on }, { errorTitle: said('labib.ft.cn.toolFailed', 'Could not change the tool') } /* LABIB */));
export const setConnectorBots = async (id: string, bots: ConnectorBots): Promise<Connector | undefined> =>
  put(await call('connectors.setBots', { id, bots }, { errorTitle: said('labib.ft.cn.botsFailed', 'Could not change which bots use it') } /* LABIB */));
export const signInConnector = (id: string) => call('connectors.signIn', { id }, { errorTitle: said('labib.ft.cn.signInFailed', 'Could not start the sign-in'), timeoutMs: 30_000 } /* LABIB */);
export const signOutConnector = async (id: string): Promise<Connector | undefined> => put(await call('connectors.signOut', { id }, { errorTitle: said('labib.ft.cn.signOutFailed', 'Could not sign out') } /* LABIB */));
export async function removeConnector(id: string, name: string): Promise<boolean> {
  const r = await call('connectors.remove', { id }, { errorTitle: said('labib.ft.cn.removeFailed', `Could not remove ${name}`, { name: iso(name) }) } /* LABIB */);
  if (r) useConnectorStore.setState((s) => ({ list: s.list.filter((c) => c.id !== id) }));
  return !!r;
}
