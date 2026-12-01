/**
 * Workspaces in the window, the part with no React: which workspace the window is showing, the switcher's order, what
 * picking one does, what a join field holds, how a refusal reads, and what deleting will do. The computer keeps the
 * registry (`workspaces.*`, contract 2A); a team workspace is a team's cloud computer, which the window opens through
 * the app's own computer switch (contract 2B).
 */
import { getLocale, t } from '@appubot/chat-core';
import type { Workspace } from '@appubot/protocol';
import { MARK_COLOURS, MARK_PATTERNS, freeMark, markColour, markTaken, type Mark } from '@labib/workspaces/marks';

export const PERSONAL_ID = 'personal';

/** a workspace's name as the window shows it: Personal in the interface's own word, until it is renamed */
export const workspaceName = (w: Pick<Workspace, 'id' | 'name'>): string => (w.id === PERSONAL_ID && w.name === 'Personal' ? t('labib.workspaces.personal') : w.name);

/** the computer on screen: this one, or a cloud computer (a team's, with its id) */
export interface OnScreen { cloud: boolean; team?: string }

/**
 * The workspace the window is showing: a team's while its computer is on screen, else the one this computer serves
 * (`current`), else Personal.
 */
export function shownWorkspace(items: readonly Workspace[], on: OnScreen): Workspace | undefined {
  if (on.cloud && on.team) {
    const team = items.find((w) => w.kind === 'team' && w.team === on.team && w.state === 'active');
    if (team) return team;
  }
  return items.find((w) => w.current) ?? items.find((w) => w.id === PERSONAL_ID) ?? items[0];
}

/** the switcher's list: Personal, then the rest in the order they were made; archived ones only in Settings */
export function switcherItems(items: readonly Workspace[]): Workspace[] {
  return items.filter((w) => w.state === 'active').sort((a, b) => (a.id === PERSONAL_ID ? -1 : b.id === PERSONAL_ID ? 1 : a.createdAt - b.createdAt));
}

export const archivedItems = (items: readonly Workspace[]): Workspace[] =>
  items.filter((w) => w.state === 'archived').sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));

/**
 * What picking a workspace in the switcher does:
 * - `none`: it is the one on screen;
 * - `team`: open its team's cloud computer (the app's computer switch; the core doesn't restart);
 * - `local`: this computer already serves it, so the window only comes back from a cloud computer;
 * - `switch`: the computer moves to it (`workspaces.switch`; the window reloads), back from a cloud computer first.
 */
export type PickAction = { kind: 'none' } | { kind: 'team'; team: string } | { kind: 'local' } | { kind: 'switch'; id: string; fromCloud: boolean };

export function pickAction(target: Workspace, items: readonly Workspace[], on: OnScreen): PickAction {
  const shown = shownWorkspace(items, on);
  if (shown?.id === target.id) return { kind: 'none' };
  if (target.kind === 'team') return target.team ? { kind: 'team', team: target.team } : { kind: 'none' };
  if (target.current) return { kind: 'local' };
  return { kind: 'switch', id: target.id, fromCloud: on.cloud };
}

const CODE_RE = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/;

/**
 * What the Join field sends: an invite link as it is (any address with `/j/<code>`), or a code typed with or without
 * its dash, in either case, spaces dropped (`k7qf m2xr` → `K7QF-M2XR`). Null when it is neither.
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

/** the error codes the workspaces' methods refuse with, each with its own line */
const KNOWN = new Set(['mark_taken', 'plan_required', 'invalid', 'archived', 'offline', 'invalid_code', 'expired', 'already_member', 'not_admin', 'forbidden', 'unavailable', 'desktop_only']);

/** a refusal as a sentence for the person; anything unknown keeps the computer's own words */
export function refusal(e: unknown, name?: string): string {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && KNOWN.has(code)) return t(`labib.workspaces.error.${code}`, { name: name ?? '' });
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : String((e as { message?: unknown } | null)?.message ?? e);
  return t('labib.workspaces.error.other', { message });
}

/** a `busy` refusal's bots, named (contract 2A: `data.names`) */
export function busyNames(e: unknown): string[] | null {
  const err = e as { code?: unknown; data?: { names?: unknown } } | null;
  if (err?.code !== 'busy') return null;
  const names = Array.isArray(err.data?.names) ? err.data.names.filter((n): n is string => typeof n === 'string') : [];
  return names;
}

/**
 * names in a run, in the interface's language ("Ada, Omar" / "Ada، Omar"), each one isolated (FSI … PDI) so a Latin name
 * inside an Arabic sentence doesn't carry the punctuation after it to the wrong side
 */
export const nameList = (names: readonly string[]): string => names.map(iso).join(getLocale() === 'ar' ? '، ' : ', ');

/** a name set apart from the sentence around it (FSI … PDI), so either script reads right inside the other */
export function iso(name: string): string { return `\u2068${name}\u2069`; }

/** what deleting this workspace does: Personal stays; a team's is archived by its backend; one never used goes at once */
export type DeleteOutcome = 'forbidden' | 'now' | 'archive' | 'team';
export function deleteOutcome(w: Workspace): DeleteOutcome {
  if (w.id === PERSONAL_ID) return 'forbidden';
  if (w.kind === 'team') return 'team';
  return w.usedAt === undefined ? 'now' : 'archive';
}

/** six calendar months after a moment (when an archive is purged unless it is used again: contract 2A) */
export function sixMonthsAfter(at: number): number {
  const d = new Date(at);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 6);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

/** a date in the interface's language, with Latin digits in Arabic too (Labib's rule) */
export function shortDate(at: number, lang: 'en' | 'ar'): string {
  return new Date(at).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** a mark's spoken name ("Amber, Diamond") */
export function markLabel(m: Pick<Mark, 'colour' | 'pattern'>): string {
  const colour = MARK_COLOURS[m.colour]?.id ?? MARK_COLOURS[0]!.id;
  const pattern = MARK_PATTERNS[m.pattern]?.id ?? MARK_PATTERNS[0]!.id;
  return t('labib.workspaces.mark.label', { colour: t(`labib.workspaces.colour.${colour}`), pattern: t(`labib.workspaces.pattern.${pattern}`) });
}

/** a new workspace's first mark: a free one, the same each time the dialog opens until the list changes */
export function suggestMark(items: readonly Workspace[], random: () => number = Math.random): Mark {
  return freeMark(items, random) ?? { colour: 0, pattern: 0 };
}

export { freeMark, markColour, markTaken };

/** what the New workspace form sends, or why it can't yet */
export interface NewForm { name: string; who: 'me' | 'team'; mark: Mark }
export function newFormProblem(f: NewForm, items: readonly Workspace[], paid: boolean): 'name' | 'mark' | 'plan' | null {
  const name = f.name.trim();
  if (!name || name.length > 60) return 'name';
  if (markTaken(items, f.mark)) return 'mark';
  if (f.who === 'team' && !paid) return 'plan';
  return null;
}
