/**
 * Workspaces on the phone (contract 2D): the switcher at the top of the main screens and its sheet. The phone is a screen
 * onto one computer, which serves one workspace at a time; switching moves that whole computer (`workspaces.switch`,
 * contract 2A), so the phone only asks and then waits for the computer to come back on the other workspace: its core
 * restarts, the socket drops, and the next hello carries a new `bootId`. A team's workspace lives on that team's cloud
 * computer, which the phone opens only when it is paired with it (its pairing's host is the item's `teamUrl`).
 *
 * Pure: the state in, a new state out, so it runs in Node tests; platform/app.ts holds it in the model and makes the calls.
 */
import type { Workspace } from '@appubot/protocol';
import { markTaken, type Mark } from '@labib/workspaces/marks';
import type { Computer } from './computers';

export const PERSONAL_ID = 'personal';

/** a switch the computer agreed to, shown ("Switching to {name}…") until the computer comes back with a new run */
export interface Switching {
  id: string;
  name: string;
  /** the computer's run (`bootId`) when it was asked: a hello with another one is the new workspace */
  fromBoot: string | null;
  at: number;
}

export interface WorkspacesModel {
  /**
   * Each paired computer's workspaces as it last listed them, by the phone's id for that computer (kept across starts,
   * so the switcher shows at once). An empty list: that computer has none to offer (an older core, a cloud computer, a
   * phone that can only look). Absent: not read yet.
   */
  lists: Record<string, Workspace[]>;
  switching: Switching | null;
}

export const emptyWorkspaces = (): WorkspacesModel => ({ lists: {}, switching: null });

/** how long "Switching to…" waits for the computer to come back before it lets go (a switch takes a few seconds) */
export const SWITCH_WAIT_MS = 45_000;

/** a workspace's name as the person reads it: Personal in the phone's own word, until it is renamed (as the window does) */
export const workspaceName = (w: Pick<Workspace, 'id' | 'name'>, personal: string): string => (w.id === PERSONAL_ID && w.name === 'Personal' ? personal : w.name);

/** the sheet's list: the ones open for use, Personal first, then in the order they were made (archived ones stay on the computer's Settings) */
export function switcherItems(items: readonly Workspace[]): Workspace[] {
  return items.filter((w) => w.state === 'active').sort((a, b) => (a.id === PERSONAL_ID ? -1 : b.id === PERSONAL_ID ? 1 : a.createdAt - b.createdAt));
}

/** the host of an address (`https://acme.c.labib.bot` → `acme.c.labib.bot`), lower case; null when it isn't one */
export function hostOf(url: string | undefined): string | null {
  const m = url ? /^https?:\/\/([^/:?#\s]+)/i.exec(url.trim()) : null;
  return m ? m[1]!.toLowerCase() : null;
}

/** the paired computer a team workspace lives on: one whose pairing reached the team computer's public address */
export function teamComputer(w: Pick<Workspace, 'kind' | 'teamUrl'>, computers: readonly Computer[]): Computer | null {
  const host = w.kind === 'team' ? hostOf(w.teamUrl) : null;
  if (!host) return null;
  return computers.find((c) => c.hosts.some((h) => h.toLowerCase() === host)) ?? null;
}

/**
 * What the switcher shows for the computer on screen:
 * - `local`: it serves workspaces itself; `current` is the one it serves now;
 * - `team`: it is a team's computer, known from another paired computer's list (`home`), whose items the sheet offers;
 * - `none`: no workspaces to show (the switcher hides).
 */
export type Shown =
  | { kind: 'none' }
  | { kind: 'local' | 'team'; home: string; items: Workspace[]; current: Workspace };

export function shownWorkspace(m: WorkspacesModel, computers: readonly Computer[], activeId: string | null): Shown {
  if (!activeId) return { kind: 'none' };
  const own = m.lists[activeId];
  const current = own?.find((w) => w.current && w.state === 'active');
  if (own && current) return { kind: 'local', home: activeId, items: own, current };
  const active = computers.find((c) => c.id === activeId);
  if (!active) return { kind: 'none' };
  for (const [home, items] of Object.entries(m.lists)) {
    if (home === activeId || !computers.some((c) => c.id === home)) continue;
    const team = items.find((w) => w.kind === 'team' && w.state === 'active' && teamComputer(w, [active]));
    if (team) return { kind: 'team', home, items, current: team };
  }
  return { kind: 'none' };
}

/**
 * What picking a workspace in the sheet does:
 * - `none`: it is the one on screen;
 * - `switch`: the computer on screen moves to it;
 * - `computer`: open another paired computer (a team's; or back to `home` from a team's, then `thenSwitch` there);
 * - `unpaired`: a team's computer this phone isn't paired with (one line says how to reach it).
 */
export type PickAction =
  | { kind: 'none' }
  | { kind: 'switch'; id: string }
  | { kind: 'computer'; computerId: string; thenSwitch?: string }
  | { kind: 'unpaired' };

export function pickAction(target: Workspace, shown: Shown, computers: readonly Computer[]): PickAction {
  if (shown.kind === 'none' || shown.current.id === target.id) return { kind: 'none' };
  if (target.kind === 'team') {
    const c = teamComputer(target, computers);
    return c ? { kind: 'computer', computerId: c.id } : { kind: 'unpaired' };
  }
  if (shown.kind === 'team') return { kind: 'computer', computerId: shown.home, ...(target.current ? {} : { thenSwitch: target.id }) };
  return target.current ? { kind: 'none' } : { kind: 'switch', id: target.id };
}

/* ---------- switching ---------- */

/** what a refusal carries: the gateway's code, its words, and its data (`busy` names the bots) */
interface Refusal { code?: unknown; message?: unknown; data?: unknown }

/** a `busy` refusal's bots, named (contract 2A: `data.names`); null for any other answer */
export function busyNames(e: unknown): string[] | null {
  const err = e as Refusal | null;
  if (err?.code !== 'busy') return null;
  const names = (err.data as { names?: unknown } | undefined)?.names;
  return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : [];
}

export type SwitchOutcome =
  | { kind: 'switching'; switching: Switching }
  | { kind: 'busy'; names: string[] }
  | { kind: 'refused'; code: string; message: string };

/**
 * Ask the computer on screen to move to `target` (`workspaces.switch`; `force` stops the bots' turns). The answer goes
 * out before the core stops, but a line that drops just then may lose it: a dropped line counts as switching too, and
 * the wait for the new run settles it either way.
 */
export async function requestSwitch(
  call: (method: 'workspaces.switch', params: { id: string; force: boolean }) => Promise<unknown>,
  target: Pick<Workspace, 'id' | 'name'>,
  o: { force?: boolean; bootId: string | null; now: number; personal: string },
): Promise<SwitchOutcome> {
  const switching: Switching = { id: target.id, name: workspaceName(target, o.personal), fromBoot: o.bootId, at: o.now };
  try {
    await call('workspaces.switch', { id: target.id, force: o.force === true });
    return { kind: 'switching', switching };
  } catch (e) {
    const names = busyNames(e);
    if (names) return { kind: 'busy', names };
    const err = e as Refusal | null;
    const code = typeof err?.code === 'string' ? err.code : 'error';
    if (code === 'disconnected' || code === 'closed') return { kind: 'switching', switching };
    return { kind: 'refused', code, message: typeof err?.message === 'string' ? err.message : String(e) };
  }
}

/** a hello from the computer: whether it is the new workspace's (another run than the one asked), which ends the wait */
export function resynced(s: Switching | null, hello: { bootId: string | null; resumed: boolean }): boolean {
  if (!s) return false;
  if (s.fromBoot && hello.bootId) return hello.bootId !== s.fromBoot;
  // a computer that names no run: a stream that couldn't be continued is the restart
  return !hello.resumed;
}

/** the wait is over without a new run (the computer didn't come back in time): let go of "Switching to…" */
export const switchTimedOut = (s: Switching | null, now: number): boolean => !!s && now - s.at > SWITCH_WAIT_MS;

/** a computer's list, as it answered `workspaces.list` (or `workspaces.updated` said) */
export function withList(m: WorkspacesModel, computerId: string, items: readonly Workspace[]): WorkspacesModel {
  return { ...m, lists: { ...m.lists, [computerId]: [...items] } };
}

/** a computer that can't list workspaces (an older core, a cloud computer, a phone that can only look): nothing to show for it */
export const listUnavailable = (code: string): boolean => ['unavailable', 'unsupported', 'forbidden', 'unknown_method'].includes(code);

/** a computer unpaired: its list goes */
export function forgetComputer(m: WorkspacesModel, computerId: string): WorkspacesModel {
  if (!(computerId in m.lists)) return m;
  const lists = { ...m.lists };
  delete lists[computerId];
  return { ...m, lists };
}

/** one workspace changed (muted), as the computer answered `workspaces.update` */
export function withItem(m: WorkspacesModel, computerId: string, item: Workspace): WorkspacesModel {
  const list = m.lists[computerId];
  return list ? withList(m, computerId, list.map((w) => (w.id === item.id ? item : w))) : m;
}

/* ---------- joining and making ---------- */

const CODE_RE = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/;

/**
 * What the Join field sends (the window's `joinInput`, @labib/ui/workspaces/model.ts): an invite link as it is (any
 * address with `/j/<code>`), or a code typed with or without its dash, in either case, spaces dropped (`k7qf m2xr` →
 * `K7QF-M2XR`). Null when it is neither.
 */
export function joinInput(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const link = /^(?:https?:\/\/)?[^\s/]+\.[^\s/]+\/j\/([A-Za-z0-9-]{8,9})\/?$/.exec(s);
  if (link) {
    const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    return url.length <= 300 ? url : null;
  }
  const code = s.replace(/\s+/g, '').toUpperCase();
  if (!CODE_RE.test(code)) return null;
  return code.includes('-') ? code : `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** why New workspace can't be made yet: no name, or another workspace on the computer wears the mark */
export function newProblem(name: string, mark: Pick<Mark, 'colour' | 'pattern'>, items: readonly Workspace[]): 'name' | 'mark' | null {
  const n = name.trim();
  if (!n || n.length > 60) return 'name';
  if (markTaken(items, mark)) return 'mark';
  return null;
}

/** the refusals the sheet has its own words for (`ws.error.<code>`); anything else keeps the computer's words */
export const KNOWN_REFUSALS = ['mark_taken', 'plan_required', 'invalid', 'archived', 'offline', 'invalid_code', 'expired', 'already_member', 'unavailable', 'forbidden', 'email_unverified'] as const;
export type KnownRefusal = (typeof KNOWN_REFUSALS)[number];
export const knownRefusal = (code: unknown): code is KnownRefusal => typeof code === 'string' && (KNOWN_REFUSALS as readonly string[]).includes(code);

/**
 * a name set apart from the sentence around it (FSI … PDI): a Latin name keeps its punctuation where it belongs, and one
 * that opens an Arabic sentence ("Acme على كمبيوتر فريقها…") doesn't turn the whole paragraph left to right
 */
export const iso = (name: string): string => `\u2068${name}\u2069`;

/** names in a run, each set apart, in the language's own list */
export const nameList = (names: readonly string[], lang: 'ar' | 'en'): string => names.map(iso).join(lang === 'ar' ? '، ' : ', ');

/* ---------- kept on the phone ---------- */

/** what was saved, read back: a list that doesn't hold together is dropped rather than trusted */
export function parseLists(raw: string | null, valid: (w: unknown) => Workspace | null): Record<string, Workspace[]> {
  if (!raw) return {};
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return {}; }
  const out: Record<string, Workspace[]> = {};
  if (!data || typeof data !== 'object') return out;
  for (const [id, list] of Object.entries(data as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const items = list.map(valid).filter((w): w is Workspace => !!w);
    if (items.length === list.length) out[id] = items;
  }
  return out;
}
