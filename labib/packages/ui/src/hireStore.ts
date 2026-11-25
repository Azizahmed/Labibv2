/**
 * What the window knows about the Hire a team pages: whether one is open and which, and what it needs from the app
 * (the bridge). Kept apart from the pages so the sidebar's button imports this and not the catalogue and the pages, which
 * are a chunk fetched when one first opens.
 */
import type { GatewayCall, Hired } from '@labib/catalogue';

/** An agent engine a new bot can run on. */
export interface ProviderChoice {
  id: string;
  name: string;
  installed: boolean;
  enabled: boolean;
}

/** What the pages need from the app: its gateway, its engines, and what to do once something is hired. */
export interface HireBridge {
  /** one call of the window's gateway client (the computer on screen) */
  call: GatewayCall;
  providers: readonly ProviderChoice[];
  /** Settings' default agent for new bots */
  defaultProviderId: string;
  /** called once a hire is done, before the pages close (the app selects what was made) */
  onHired?: (hired: Hired, what: 'team' | 'agent') => void;
}

export type HirePage = 'gallery' | 'agent';

export interface HireUi {
  page: HirePage | null;
  bridge: HireBridge | null;
}

let state: HireUi = { page: null, bridge: null };
const listeners = new Set<() => void>();
const set = (next: HireUi): void => {
  state = next;
  for (const l of listeners) l();
};

export const getHireUi = (): HireUi => state;
export const subscribeHire = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

/** Open Hire a team (the gallery) or the new-agent page. */
export const openHire = (bridge: HireBridge, page: HirePage = 'gallery'): void => set({ page, bridge });
/** Switch between the two while open. */
export const showHirePage = (page: HirePage): void => { if (state.bridge) set({ page, bridge: state.bridge }); };
export const closeHire = (): void => set({ page: null, bridge: null });

/** The engines a hire can use: installed and switched on. */
export const usableProviders = (bridge: HireBridge): ProviderChoice[] => bridge.providers.filter((p) => p.installed && p.enabled);

/** The engine a hire starts on: Settings' default when it can run, else the first that can, else none. */
export function defaultEngine(bridge: HireBridge): string | undefined {
  const usable = usableProviders(bridge);
  return usable.find((p) => p.id === bridge.defaultProviderId)?.id ?? usable[0]?.id;
}
