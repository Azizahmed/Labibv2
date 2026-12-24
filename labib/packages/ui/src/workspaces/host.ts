/**
 * What the workspaces' parts take from the window (apps/desktop's `features/workspaces/WorkspacesHost.tsx`): its own
 * controls (`kit`), the computer's methods and the app's actions (`bridge`), and the small store they share. The calls
 * always go to this computer's own gateway: it keeps the registry, whichever computer is on screen.
 */
import { useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import type { MethodName, MethodParams, MethodResult, Workspace } from '@appubot/protocol';

export type WorkspacesMethod = Extract<MethodName, `workspaces.${string}`>;

export interface WorkspaceTeamInfo { name: string; members: number; admin: boolean }

export interface WorkspacesBridge {
  /** a call to this computer's gateway; it throws the computer's refusal (`code`, `data`) */
  call<M extends WorkspacesMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  /** `workspaces.updated` from this computer */
  onUpdated(fn: (items: Workspace[]) => void): () => void;
  /** the computer on screen, as a hook: this one, or a cloud computer (a team's, with its id) */
  useOnScreen(): { cloud: boolean; team?: string };
  /** the plan as the app knows it, as a hook: its name ("Pro", "Free"), and whether it is a paid one */
  usePlan(): { name: string; paid: boolean };
  /** a team the account is on, as a hook (undefined when the account doesn't list it) */
  useTeam(team: string | undefined): WorkspaceTeamInfo | undefined;
  /** open a team's cloud computer (the app's computer switch) */
  openTeam(team: string): Promise<void>;
  /** come back to this computer from a cloud computer */
  openLocal(): Promise<void>;
  /** Settings › Plan, where an upgrade starts */
  openPlan(): void;
  /** Settings › Team, the team's members */
  openTeamMembers(team: string): void;
  /** Settings › Workspace › General */
  openSettings(): void;
  /** an address in the browser (a checkout) */
  openUrl(url: string): void;
  copy(text: string): void;
  toast(title: string, level?: 'success' | 'error' | 'info', body?: string): void;
  /** the app's confirmation dialog */
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  /** the real computer restarts its core and the window reloads after a switch; the preview only moves the tick */
  reloadsOnSwitch: boolean;
  /** opens the app's own "Verify your email"; absent, or false when this account can't be asked now: only the words show */
  confirmEmail?: { can(): boolean; open(): void };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface WorkspacesKit {
  Menu: ComponentType<any>;
  Dialog: ComponentType<any>;
  Button: ComponentType<any>;
  Input: ComponentType<any>;
  Switch: ComponentType<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }>;
  Tooltip: ComponentType<{ label: ReactNode; children: any; side?: any }>;
  Spinner: ComponentType<{ size?: number; className?: string }>;
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; action?: ReactNode; bare?: boolean; children: ReactNode }>;
  SettingRow: ComponentType<{ title: ReactNode; description?: ReactNode; children?: ReactNode; controlClassName?: string }>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ---------- the store: the list, the switch under way, the dialog open ---------- */

export interface WorkspacesUi {
  items: Workspace[];
  loaded: boolean;
  /** the workspace being switched to (its name), while the window waits */
  switching: string | null;
  /** a switch refused as busy: whom to stop, and where to go */
  busy: { target: Workspace; names: string[] } | null;
  dialog: 'new' | 'join' | null;
  /** the code Join a workspace opens with (a join link, `labib://cloud/join?code=…`) */
  joinCode: string | null;
  /** New workspace or Join was refused because the account's email isn't confirmed: the dialog offers the way to */
  emailAsk: boolean;
}

let state: WorkspacesUi = { items: [], loaded: false, switching: null, busy: null, dialog: null, joinCode: null, emailAsk: false };
const listeners = new Set<() => void>();
export function setWorkspacesUi(patch: Partial<WorkspacesUi>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const workspacesUi = (): WorkspacesUi => state;
/** Join a workspace, with a join link's code filled in when there is one (the person still asks to join) */
export function openJoin(code?: string): void {
  setWorkspacesUi({ dialog: 'join', joinCode: code ?? null });
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useWorkspacesUi<T>(pick: (s: WorkspacesUi) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

let watching: (() => void) | null = null;
let loading: Promise<void> | null = null;
/** read the list once and follow `workspaces.updated` (once per window) */
export function watchWorkspaces(bridge: WorkspacesBridge): Promise<void> {
  if (!watching) watching = bridge.onUpdated((items) => setWorkspacesUi({ items, loaded: true }));
  loading ??= bridge.call('workspaces.list', {}).then(
    (r) => setWorkspacesUi({ items: r.items, loaded: true }),
    () => { loading = null; },
  );
  return loading;
}

/** for tests: start again */
export function resetWorkspacesUi(items: Workspace[] = []): void {
  watching?.();
  watching = null;
  loading = null;
  state = { items, loaded: items.length > 0, switching: null, busy: null, dialog: null, joinCode: null, emailAsk: false };
  for (const l of listeners) l();
}
