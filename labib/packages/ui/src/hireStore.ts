/**
 * What the window knows about the Hire a team pages: whether one is open and which, and what it needs from the app
 * (the bridge). Kept apart from the pages so the sidebar's button imports this and not the catalogue and the pages, which
 * are a chunk fetched when one first opens.
 */
import type { GatewayCall, Hired } from '@labib/catalogue';
import type { ExistingAgent } from './teamWizard';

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
  /** Settings' permission mode for new bots (`defaultModeId`): the choice New agent starts on (absent: Auto) */
  defaultModeId?: string;
  /** called once a hire is done, before the pages close (the app selects what was made) */
  onHired?: (hired: Hired, what: 'team' | 'agent') => void;
  /** the person's agents on that computer, which a team can take in (absent: none offered) */
  bots?: readonly ExistingAgent[];
  /** that computer's home folder, where a team's own folder goes by default */
  homeDir?: string;
  /** the folders its rooms already work in, so a new team's default folder is its own */
  teamFolders?: readonly string[];
  /** the system's folder picker: absent when the computer on screen is another one (its folders aren't this one's) */
  pickFolder?: () => Promise<string | null>;
  /**
   * the window's own Apps flow for one app (Composio's sign-in first when needed, then the app's page in the browser),
   * offered once a ready agent that needs it is hired; absent: `apps.connect` straight
   */
  connectApp?: (slug: string) => Promise<unknown>;
}

/** `team`: the hire-a-team wizard for `teamId` */
export type HirePage = 'gallery' | 'agent' | 'team';

export interface HireUi {
  page: HirePage | null;
  bridge: HireBridge | null;
  /** the team the wizard is hiring (page `team`) */
  teamId?: string;
  /** opened straight on a team's wizard from elsewhere (the Marketplace): its Back on the first step closes it and calls this (its ✕ just closes) */
  back?: () => void;
  /** the new-agent page was opened from the gallery (its Back returns there), not straight from New agent */
  fromGallery?: boolean;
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
/**
 * Switch between the gallery and the new-agent page while open (the wizard's Back on its first step goes back to the gallery). A wizard
 * opened from elsewhere (`openTeamHire`) has no gallery behind it: going back closes it and returns there.
 */
export const showHirePage = (page: Exclude<HirePage, 'team'>): void => {
  if (!state.bridge) return;
  if (state.back && page === 'gallery') {
    const back = state.back;
    closeHire();
    back();
    return;
  }
  set({ page, bridge: state.bridge, ...(page === 'agent' ? { fromGallery: true } : {}) });
};
/**
 * Open the hire-a-team wizard for a team straight away (the Marketplace's Hire): the same wizard, and the same room it
 * makes, as from the gallery. Back on its first step closes it and calls `back`.
 */
export const openTeamHire = (bridge: HireBridge, teamId: string, back?: () => void): void =>
  set({ page: 'team', bridge, teamId, ...(back ? { back } : {}) });
/** Open the hire-a-team wizard for one of the gallery's teams. */
export const openTeamWizard = (teamId: string): void => { if (state.bridge) set({ page: 'team', bridge: state.bridge, teamId }); };
export const closeHire = (): void => set({ page: null, bridge: null });

/** The engines a hire can use: installed and switched on. */
export const usableProviders = (bridge: HireBridge): ProviderChoice[] => bridge.providers.filter((p) => p.installed && p.enabled);

/** The engine a hire starts on: Settings' default when it can run, else the first that can, else none. */
export function defaultEngine(bridge: HireBridge): string | undefined {
  const usable = usableProviders(bridge);
  return usable.find((p) => p.id === bridge.defaultProviderId)?.id ?? usable[0]?.id;
}
