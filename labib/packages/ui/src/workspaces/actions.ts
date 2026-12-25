/**
 * What the switcher and Settings do with the computer: switch (with the busy question), make a workspace (on this
 * computer, or a team's), join one, delete one. Each reports through the bridge's toasts; the store carries the
 * switching moment and the busy question.
 */
import { t } from '@appubot/chat-core';
import type { Workspace } from '@appubot/protocol';
import type { Mark } from '@labib/workspaces/marks';
import { setWorkspacesUi, workspacesUi, type WorkspacesBridge } from './host';
import { busyNames, deleteOutcome, iso, nameList, pickAction, refusal, workspaceName, type OnScreen } from './model';

/** how long the window waits for its own reload after a switch before it gives up waiting (the real app) */
const RELOAD_WAIT_MS = 20_000;
/** the shortest the switching moment shows in the preview, where nothing reloads */
const PREVIEW_HOLD_MS = 900;

let releaseTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * The switching moment lasts until the window reloads on the new workspace. Should the reload never come, it lets go
 * after a while; in the preview, where nothing reloads, it shows briefly once the tick has moved.
 */
function holdSwitching(bridge: WorkspacesBridge): void {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => { releaseTimer = null; setWorkspacesUi({ switching: null }); }, bridge.reloadsOnSwitch ? RELOAD_WAIT_MS : PREVIEW_HOLD_MS);
}

/**
 * Pick a workspace in the switcher. A team's opens its cloud computer; one this computer already serves only brings
 * the window back from a cloud computer; any other moves the computer (`workspaces.switch`), and a bot mid-turn makes
 * that a question (`busy`), whose "Switch anyway" comes back here with `force`.
 */
export async function pickWorkspace(bridge: WorkspacesBridge, target: Workspace, on: OnScreen, force = false): Promise<void> {
  const action = pickAction(target, workspacesUi().items, on);
  if (action.kind === 'none') return;
  if (action.kind === 'team') { await bridge.openTeam(action.team); return; }
  if (action.kind === 'local') { await bridge.openLocal(); return; }
  setWorkspacesUi({ busy: null });
  try {
    // back on this computer first, so the reload that follows opens here and not on the cloud computer
    if (action.fromCloud) await bridge.openLocal();
    setWorkspacesUi({ switching: workspaceName(target) });
    await bridge.call('workspaces.switch', { id: action.id, force });
    holdSwitching(bridge);
  } catch (e) {
    setWorkspacesUi({ switching: null });
    const names = busyNames(e);
    if (names) setWorkspacesUi({ busy: { target, names } });
    else bridge.toast(refusal(e, workspaceName(target)), 'error');
  }
}

/**
 * Make a workspace. Just me: on this computer, then switched to (a busy computer asks first, as any switch does). Team:
 * the backend makes the team and its computer (`workspaces.team`), or answers with a checkout to pay first, which the
 * computer's core has opened in the browser by then (this method answers its own window only, never the web). Returns a
 * refusal's line for the dialog, or null when it's done.
 */
export async function createWorkspace(bridge: WorkspacesBridge, f: { name: string; who: 'me' | 'team'; mark: Mark }, on: OnScreen): Promise<string | null> {
  const name = f.name.trim();
  const mark = { colour: f.mark.colour, pattern: f.mark.pattern };
  setWorkspacesUi({ emailAsk: false });
  try {
    if (f.who === 'team') {
      const r = await bridge.call('workspaces.team', { name, mark });
      if (r.status === 'checkout') {
        bridge.toast(t('labib.workspaces.checkout'), 'info');
        return null;
      }
      bridge.toast(t('labib.workspaces.teamCreated', { name: iso(name) }), 'success');
      if (r.workspace?.team) await bridge.openTeam(r.workspace.team);
      return null;
    }
    const made = await bridge.call('workspaces.create', { name, mark, switchTo: false });
    const items = workspacesUi().items;
    if (!items.some((w) => w.id === made.id)) setWorkspacesUi({ items: [...items, made] });
    await pickWorkspace(bridge, made, on);
    return null;
  } catch (e) {
    setWorkspacesUi({ emailAsk: needsEmail(bridge, e) });
    return refusal(e, name);
  }
}

/** refused for an unconfirmed email, on an account the app can confirm here */
const needsEmail = (bridge: WorkspacesBridge, e: unknown): boolean => (e as { code?: unknown } | null)?.code === 'email_unverified' && !!bridge.confirmEmail?.can();

/** Ask to join with a code or a link: `pending` (an admin accepts) or `joined` (its computer opens). */
export async function joinWorkspace(bridge: WorkspacesBridge, code: string): Promise<{ status: 'pending' | 'joined'; name?: string } | { error: string }> {
  setWorkspacesUi({ emailAsk: false });
  try {
    const r = await bridge.call('workspaces.join', { code });
    if (r.status === 'joined') {
      // `team` is the team's name (2C); its id, which its computer opens by, is the workspace's
      if (r.workspace?.team) await bridge.openTeam(r.workspace.team);
      const name = r.workspace ? workspaceName(r.workspace) : r.team;
      return { status: 'joined', ...(name ? { name } : {}) };
    }
    return { status: 'pending' };
  } catch (e) {
    setWorkspacesUi({ emailAsk: needsEmail(bridge, e) });
    return { error: refusal(e) };
  }
}

/** Delete a workspace, after the confirmation that says whether it goes now or is archived for six months. */
export function deleteWorkspace(bridge: WorkspacesBridge, w: Workspace): void {
  const outcome = deleteOutcome(w);
  if (outcome === 'forbidden') return;
  const name = iso(workspaceName(w));
  bridge.confirm({
    title: t('labib.workspaces.delete.title', { name }),
    body: t(outcome === 'now' ? 'labib.workspaces.delete.now' : outcome === 'team' ? 'labib.workspaces.delete.team' : 'labib.workspaces.delete.archive'),
    confirmLabel: t(outcome === 'now' ? 'labib.workspaces.delete.confirmNow' : 'labib.workspaces.delete.confirmArchive'),
    danger: true,
    onConfirm: async () => {
      try {
        // the current one: the computer moves to Personal first, and the window with it
        if (w.current) setWorkspacesUi({ switching: t('labib.workspaces.personal') });
        const r = await bridge.call('workspaces.delete', { id: w.id });
        bridge.toast(t(r.outcome === 'deleted' ? 'labib.workspaces.deleted' : 'labib.workspaces.archivedToast', { name }), 'success');
        if (w.current) holdSwitching(bridge);
      } catch (e) {
        setWorkspacesUi({ switching: null });
        const names = busyNames(e);
        bridge.toast(names ? t('labib.workspaces.busy.body', { names: nameList(names) }) : refusal(e, name), 'error');
      }
    },
  });
}

/** mute or unmute a workspace's notifications */
export async function setMuted(bridge: WorkspacesBridge, w: Workspace, muted: boolean): Promise<void> {
  try {
    await bridge.call('workspaces.update', { id: w.id, muted });
    bridge.toast(t(muted ? 'labib.workspaces.muted' : 'labib.workspaces.unmuted', { name: iso(workspaceName(w)) }), 'success');
  } catch (e) {
    bridge.toast(refusal(e, workspaceName(w)), 'error');
  }
}
