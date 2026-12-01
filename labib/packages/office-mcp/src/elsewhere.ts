/**
 * Acting in a workspace that isn't open. Only one core runs, on the open workspace, so a change (a message to a bot, a
 * new bot, a routine, a setting) can only be made there. Asked for one in another workspace, the manager is refused, and
 * the person is offered a card to open that workspace. The card is the person's to answer, as every card is: when they
 * accept, the computer moves once nothing is running (the manager's own turn ends first), and nothing is done there
 * for them: the manager is asked again in that workspace.
 */
import type { CallerContext, OfficeCore } from './core';
import { officeLang } from './manager';
import { lookUpBot } from './read';
import { botsIn, currentWorkspace, findWorkspace, type OfficeWorkspaceItem, type OfficeWorkspaces } from './workspaces';

/** What the host answers and audits for a call it would not run in another workspace. */
export class NotOpen extends Error {
  constructor(readonly text: string, readonly target: string, readonly outcome: string) {
    super(text);
    this.name = 'NotOpen';
  }
}

const shownName = (w: OfficeWorkspaceItem, lang: 'ar' | 'en'): string => (w.id === 'personal' && lang === 'ar' ? 'المساحة الشخصية' : w.name);

/** The card that offers to open `target`. */
const CARD = {
  en: (manager: string, to: string, from: string, what: string) => ({
    question: [`${manager} needs “${to}” open to ${what}.`, '', `Only the workspace Labib has open can be changed, and that is “${from}”. Open “${to}”? Labib moves there once the work running now ends, and the window reloads. Nothing is done in “${to}” until you ask again there.`].join('\n'),
    yes: `Open ${to}`,
    no: 'Not now',
  }),
  ar: (manager: string, to: string, from: string, what: string) => ({
    question: [`يحتاج ${manager} أن تكون «${to}» مفتوحة كي ${what}.`, '', `لا يتغير إلا ما في مساحة العمل المفتوحة في لبيب، وهي «${from}». أتفتح «${to}»؟ ينتقل لبيب إليها حين ينتهي العمل الجاري الآن، ويُعاد تحميل النافذة. ولا يُفعل شيء في «${to}» حتى تطلبه هناك من جديد.`].join('\n'),
    yes: `افتح ${to}`,
    no: 'ليس الآن',
  }),
} as const;

/** What the manager wanted to do, as the card says it. */
export const WHAT = {
  office_message: { en: 'message its bots', ar: 'يراسل وكلاءها' },
  setting_suggest: { en: 'change its settings', ar: 'يغيّر إعداداتها' },
  safety_mode: { en: 'change its approval modes', ar: 'يغيّر أوضاع الموافقة فيها' },
  hire_team: { en: 'hire a team there', ar: 'يوظّف فريقًا فيها' },
  office_create_bot: { en: 'make a bot there', ar: 'ينشئ وكيلًا فيها' },
  office_update_bot: { en: 'change its bots', ar: 'يغيّر وكلاءها' },
  office_create_routine: { en: 'make a routine there', ar: 'ينشئ روتينًا فيها' },
} as const;
export type ActingTool = keyof typeof WHAT;
export const isActing = (tool: string): tool is ActingTool => Object.prototype.hasOwnProperty.call(WHAT, tool);

/**
 * The workspace an acting call is for, when it isn't the open one: named by `workspace`, or found by its bot (a bot that
 * isn't here but is in exactly one other workspace). Undefined: the open one, or no other workspace knows the bot (the
 * usual "No bot" answer follows).
 */
export function otherWorkspaceOf(core: OfficeCore, ws: OfficeWorkspaces | undefined, args: Record<string, unknown>): OfficeWorkspaceItem | undefined {
  if (!ws) return undefined;
  if (typeof args.workspace === 'string' && args.workspace.trim()) {
    const item = findWorkspace(ws, args.workspace);
    return item.current ? undefined : item;
  }
  if (typeof args.bot !== 'string' || !args.bot.trim() || lookUpBot(core.s, args.bot)) return undefined;
  if (['default', 'new bots', 'defaults'].includes(args.bot.trim().toLowerCase())) return undefined;
  const holders = workspacesWithBot(ws, args.bot).filter((w) => !w.archived);
  return holders.length === 1 ? holders[0] : undefined;
}

/** The other local workspaces that have a bot by this id or name (read from their files). */
export function workspacesWithBot(ws: OfficeWorkspaces, ref: string): OfficeWorkspaceItem[] {
  return ws.list().filter((w) => !w.current && w.kind === 'local').filter((w) => {
    const dir = ws.dataDir(w.id);
    return !!dir && !!lookUpBot({ bots: { list: () => botsIn(dir) } }, ref);
  });
}

/**
 * Refuses an acting call in `target` and offers the person a card to open it. Always throws `NotOpen`: the change is
 * never made from here, whatever the answer.
 */
export async function refuseElsewhere(core: OfficeCore, ws: OfficeWorkspaces, a: CallerContext, tool: ActingTool, target: OfficeWorkspaceItem): Promise<never> {
  if (target.kind === 'team') {
    throw new NotOpen(`"${target.name}" is a team workspace: it lives on its team's cloud computer, which has its own Office manager for each member. Nothing was done; this computer can't reach it.`, target.id, 'refused: team_workspace');
  }
  if (target.archived) {
    throw new NotOpen(`"${target.name}" is archived. Nothing was done; the person restores it in Settings › Workspace before anything can happen there.`, target.id, 'refused: archived_workspace');
  }
  const lang = officeLang(core);
  const open = currentWorkspace(ws);
  const manager = core.s.bots.get(a.botId)?.name ?? (lang === 'ar' ? 'مدير المكتب' : 'The Office manager');
  const card = CARD[lang](manager, shownName(target, lang), open ? shownName(open, lang) : '', WHAT[tool][lang]);
  const o = await core.s.agentBridge.open(a, { question: card.question, options: [card.yes, card.no] }, 600);
  const yes = !!o && !o.declined && o.answer.trim() === card.yes;
  if (yes) ws.open(target.id);
  const tail = yes
    ? `The person agreed to open it: Labib moves to "${target.name}" once your turn and any other running work end, and this conversation stops there. Say so in a line and end your turn; they will ask you again in "${target.name}".`
    : o ? `The person keeps "${open?.name ?? 'this workspace'}" open.` : 'The person did not answer in time.';
  throw new NotOpen(`"${target.name}" isn't open: only the open workspace can be changed, so nothing was done there. ${tail}`, target.id, `refused: workspace_not_open (${yes ? 'opening' : o ? 'kept' : 'unanswered'})`);
}
