/**
 * Outward actions: what a bot does in the person's own accounts that other people see or that can't be taken back
 * (sending a message or an email, posting, paying, deleting). Each one waits a few seconds in the core before it runs
 * while the person's windows and phone count down with Undo (the owner's decision, 2026-12-04). The wait sits where
 * the core runs the bot's action, so no window has to be open and no bot can skip it: nothing here takes a call from a
 * bot, and the length is the person's setting. The core holds:
 * - connected apps' and custom connectors' tools (`agent.apps.execute`, `agent.connectors.call`);
 * - a web page's own tools and a click on a page's Send, Post, Pay or Delete button (WebMCP, `agent.web`);
 * - a shell command that sends, posts, pays or deletes, when the agent asks before running it (./command.ts);
 * - what a bot sends to a Telegram group, where people other than the person read it.
 *
 * Which tools are outward is read from their names, as Composio's slugs (`GMAIL_SEND_EMAIL`, `SLACK_CHAT_POST_MESSAGE`)
 * and custom connectors' tools (`mail__sendEmail`) spell them: the first verb that says what the tool does decides.
 */
import { actionLabel, type OutwardAction } from './action';

export { ACTION_OBJECTS, ACTION_VERBS, actionLabel, type ActionLang, type OutwardAction } from './action';
export { CLAUDE_ASK_RULES, OPENCODE_BASH_RULES, OUTWARD_COMMAND_PATTERNS, commandOutward, commandSpec, simpleCommands, type CommandOutward } from './command';
export { CORE_ERRORS, REFUSALS, refusalText, refusalWords, type RefusalKey, type RefusalLang } from './refusals';
export { placeWords, type PlaceWords } from './places';
export { OutwardRecord, RECORD_MAX, type OutwardEntry, type RecordHost } from './record';
export { BRAKE_REFUSAL, Brake, dayOf, type BrakeDay, type BrakeHost, type BrakeWhy } from './brake';
export { TOOL_VERBS, toolLineText, toolPhraseText, toolSentenceText } from './toolVerbs';
export { ENGINE_NAMES, HELD_ENGINES, commandsHeld, engineName, fullAccessWarns } from './engines';
export {
  GRAPHQL_PEEK_BYTES, NET_ANSWER_HEADER, NET_DESTINATIONS, NET_GID_POOL, NET_GIT_HTTPS, NET_NEVER, NET_PATH_GRAMMAR, NET_SERVICES, graphqlOperation, isSessionGid,
  matchPath, netAnswer, netHost, netMatch, netRulesData, netSpec, neverTouched, pathParts, sessionGid, ticketHosts,
  type GraphqlOperation, type NetDestination, type NetRefusal, type NetRequest, type NetRule, type NetService, type NetVerdict,
} from './net';

export type OutwardKind = 'send' | 'post' | 'pay' | 'delete';
export const OUTWARD_KINDS: readonly OutwardKind[] = ['send', 'post', 'pay', 'delete'];

/** How a hold ended: it ran (and worked or failed), the person pressed Undo, or the turn was stopped first. */
export type OutwardOutcome = 'done' | 'failed' | 'undone' | 'stopped';

/**
 * Where an action was caught: a tool the core runs, a terminal command the agent asked about, a web page, or the
 * network (docs/design/network-hold.md). Absent on a hold from before this was said, which was caught at the tool level.
 */
export type OutwardVia = 'tool' | 'command' | 'web' | 'network';

/** The countdown's length when the person hasn't chosen (seconds), and the range they may choose in. */
export const UNDO_SECONDS_DEFAULT = 8;
export const UNDO_SECONDS_MIN = 3;
export const UNDO_SECONDS_MAX = 30;

// verbs that say the tool acts outward, each with its kind
const VERBS: Record<string, OutwardKind> = {
  SEND: 'send', REPLY: 'send', FORWARD: 'send', INVITE: 'send', SHARE: 'send', DM: 'send',
  POST: 'post', PUBLISH: 'post', TWEET: 'post', RETWEET: 'post', COMMENT: 'post',
  PAY: 'pay', CHARGE: 'pay', PAYOUT: 'pay', REFUND: 'pay', TRANSFER: 'pay', PURCHASE: 'pay', BUY: 'pay',
  DELETE: 'delete', REMOVE: 'delete', TRASH: 'delete', DESTROY: 'delete', PURGE: 'delete', ERASE: 'delete',
};
// verbs that only look: one of these first, and the tool is not outward (`STRIPE_LIST_PAYMENT_INTENTS`)
const LOOKS = new Set(['LIST', 'GET', 'FETCH', 'SEARCH', 'FIND', 'READ', 'RETRIEVE', 'DESCRIBE', 'COUNT', 'CHECK', 'VIEW', 'LOOKUP', 'QUERY', 'DOWNLOAD', 'EXPORT', 'PREVIEW', 'ESTIMATE', 'VALIDATE', 'VERIFY', 'WATCH', 'SUBSCRIBE']);
// "create" or "add" one of these is the outward act itself (`DISCORD_CREATE_MESSAGE`, `STRIPE_CREATE_PAYMENT_INTENT`)
const MAKES = new Set(['CREATE', 'ADD', 'NEW', 'MAKE', 'SUBMIT']);
const MADE: Record<string, OutwardKind> = {
  MESSAGE: 'send', EMAIL: 'send', MAIL: 'send', CHAT: 'send',
  POST: 'post', TWEET: 'post', COMMENT: 'post', STATUS: 'post',
  PAYMENT: 'pay', CHARGE: 'pay', PAYOUT: 'pay', TRANSFER: 'pay', ORDER: 'pay',
};

// each outward verb as an action's verb (./action.ts), and the thing a verb names by itself (a DM is a message)
const VERB_KEY: Record<string, string> = {
  SEND: 'send', REPLY: 'reply', FORWARD: 'forward', INVITE: 'invite', SHARE: 'share', DM: 'send',
  POST: 'post', PUBLISH: 'publish', TWEET: 'post', RETWEET: 'repost', COMMENT: 'comment',
  PAY: 'pay', CHARGE: 'charge', PAYOUT: 'payout', REFUND: 'refund', TRANSFER: 'transfer', PURCHASE: 'buy', BUY: 'buy',
  DELETE: 'delete', REMOVE: 'delete', TRASH: 'delete', DESTROY: 'delete', PURGE: 'delete', ERASE: 'delete',
  CREATE: 'create', ADD: 'add', NEW: 'create', MAKE: 'create', SUBMIT: 'submit',
};
const VERB_OBJECT: Record<string, string> = { DM: 'message', TWEET: 'tweet' };
// the words that name what a tool acts on (./action.ts `ACTION_OBJECTS`)
const OBJECT_KEY: Record<string, string> = {
  EMAIL: 'email', MAIL: 'email', MESSAGE: 'message', MSG: 'message', SMS: 'sms', VOICE: 'voice', CHAT: 'chat',
  POST: 'post', TWEET: 'tweet', COMMENT: 'comment', REPLY: 'reply', STATUS: 'status', DRAFT: 'draft',
  PAYMENT: 'payment', CHARGE: 'charge', PAYOUT: 'payout', TRANSFER: 'transfer', REFUND: 'refund', ORDER: 'order', INVOICE: 'invoice',
  FILE: 'file', FOLDER: 'folder', PHOTO: 'photo', IMAGE: 'photo', DOCUMENT: 'document', DOC: 'document', EVENT: 'event',
  CONTACT: 'contact', USER: 'user', MEMBER: 'user', CHANNEL: 'channel', PAGE: 'page', RECORD: 'record', ROW: 'record',
  TASK: 'task', NOTE: 'note', ISSUE: 'issue', PR: 'pullRequest', REPO: 'repo', REPOSITORY: 'repo', RELEASE: 'release', PACKAGE: 'package',
};

/** A tool's name as words: `GMAIL_SEND_EMAIL`, `mail__sendEmail` and `send-email` all read SEND, EMAIL. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toUpperCase());
}

/** Whether a tool acts outward, and how; null for one that looks, drafts or changes only the person's own things. */
export function outwardKind(name: string): OutwardKind | null {
  const w = words(name);
  for (const x of w) {
    if (LOOKS.has(x)) return null;
    const k = VERBS[x];
    if (k) return k;
  }
  for (let i = 0; i < w.length; i++) {
    if (!MAKES.has(w[i]!)) continue;
    // the thing made, within the next few words (`CREATE_A_NEW_MESSAGE`); a draft goes nowhere yet
    const next = w.slice(i + 1, i + 4);
    if (next.includes('DRAFT')) return null;
    for (const x of next) {
      const k = MADE[x] ?? MADE[x.replace(/S$/, '')];
      if (k) return k;
    }
  }
  return null;
}

/** The first outward kind among tools, or null when none is. */
export function outwardOf(names: readonly string[]): OutwardKind | null {
  for (const n of names) {
    const k = outwardKind(n);
    if (k) return k;
  }
  return null;
}

/**
 * A tool's name for a person: its app and what it does (`Gmail · send email`, `Mail · send email`). Product names and
 * tool names are the app's own words, so they stay as they are in Arabic too.
 */
export function toolLabel(name: string): string {
  const { app, rest } = appOf(name);
  const what = words(rest).map((w) => w.toLowerCase()).join(' ');
  return what ? `${app} · ${what}` : app;
}

/** The app a tool belongs to, as `toolLabel` names it (`GMAIL_SEND_EMAIL` → Gmail, `mail__sendEmail` → Mail). */
function appOf(name: string): { app: string; rest: string } {
  const [app, ...rest] = name.includes('__') ? name.split('__') : [name.split('_')[0] ?? name, name.split('_').slice(1).join('_')];
  const appWords = words(app ?? '').map((w) => w.toLowerCase()).join(' ');
  return { app: appWords.charAt(0).toUpperCase() + appWords.slice(1), rest: rest.join('_') };
}

/**
 * What a tool does, as parts a language can say (./action.ts): its app, the verb that makes it outward and the first
 * thing named after it (`SLACK_CHAT_POST_MESSAGE` → Slack, post, message). `app` names it when the name doesn't (a web
 * page's tool, whose site is its app).
 */
export function toolAction(name: string, app?: string): OutwardAction {
  const own = app === undefined ? appOf(name) : { app, rest: name };
  const w = words(own.rest);
  const kind = outwardKind(own.rest || name);
  let at = w.findIndex((x) => VERB_KEY[x] && (VERBS[x] || MAKES.has(x)));
  // a "create" that isn't the outward word itself (`STRIPE_CREATE_REFUND`): the outward verb after it says it better
  const outwardAt = w.findIndex((x) => VERBS[x]);
  if (outwardAt >= 0 && (at < 0 || !VERBS[w[at]!])) at = outwardAt;
  const verbWord = at >= 0 ? w[at]! : undefined;
  const verb = verbWord ? VERB_KEY[verbWord]! : kind ?? 'send';
  let object = verbWord ? VERB_OBJECT[verbWord] : undefined;
  for (let i = at + 1; !object && i < w.length; i++) {
    const x = w[i]!;
    if (x === 'PULL' && w[i + 1] === 'REQUEST') object = 'pullRequest';
    else object = OBJECT_KEY[x] ?? OBJECT_KEY[x.replace(/S$/, '')];
  }
  return { app: own.app, verb, ...(object && object !== VERB_OBJECT_SAME[verb] ? { object } : {}) };
}
// a verb that already says its object ("refund" a refund) doesn't say it twice
const VERB_OBJECT_SAME: Record<string, string> = { refund: 'refund', charge: 'charge', payout: 'payout', transfer: 'transfer', comment: 'comment', reply: 'reply' };

/** What an outward action is, before it waits: its kind and what it runs, by name, as a person reads them and in parts. */
export interface OutwardSpec {
  kind: OutwardKind;
  tools: string[];
  labels: string[];
  actions: OutwardAction[];
  via?: OutwardVia;
}

/** The spec of one action already known to be outward (a Telegram post, a shell command): `tool` is its name in the hold. */
export function actionSpec(kind: OutwardKind, action: OutwardAction, tool: string): OutwardSpec {
  return { kind, tools: [tool], labels: [actionLabel(action)], actions: [{ ...action }] };
}

/** The spec of a batch of tools when one of them is outward, else null (they run at once). */
export function toolsSpec(tools: readonly string[], app?: string): OutwardSpec | null {
  const kind = outwardOf(tools);
  if (!kind) return null;
  const actions = tools.map((t) => toolAction(t, app));
  return { kind, tools: [...tools], labels: app === undefined ? tools.map(toolLabel) : actions.map((a) => actionLabel(a)), actions };
}

// a page's Arabic buttons: the verb or its imperative as a word of its own (so "اشترك", subscribe, and "نشرة", a
// newsletter, are not "اشتر" and "نشر"); sending and deleting also take an object joined on ("أرسلها", "احذفه")
const AR_BUTTON: [RegExp, OutwardKind][] = [
  [/(^|\s)(أرسل|ارسل|إرسال|ارسال)/, 'send'],
  [/(^|\s)(رد|الرد)(\s|$)/, 'send'],
  [/(^|\s)(انشر|نشر)(\s|$)/, 'post'],
  [/(^|\s)(ادفع|دفع|اشتر|شراء)(\s|$)|إتمام الشراء/, 'pay'],
  [/(^|\s)(احذف|حذف)/, 'delete'],
];

/**
 * A click on a page's button, by what the button says ("Send", "Pay now", "إرسال"): its spec when it acts outward,
 * else null. The site is the action's app. A button that only looks or opens ("View post", "Add to cart") is not.
 */
export function clickSpec(site: string, label: string): OutwardSpec | null {
  const text = label.trim().slice(0, 80);
  if (!text) return null;
  const kind = outwardKind(text) ?? AR_BUTTON.find(([re]) => re.test(text))?.[1];
  if (!kind) return null;
  // the button's own words say what it does (`click button (Send)`), in whichever language the page is in
  const action: OutwardAction = { app: site, verb: 'click', object: 'button', to: text };
  return { kind, tools: [`click: ${text}`], labels: [actionLabel(action)], actions: [action] };
}

/** One outward action waiting for its countdown, as the windows and the phone are told of it. */
export interface OutwardHold {
  id: string;
  threadId: string;
  botId: string;
  kind: OutwardKind;
  /** the tools it runs, by name, and as a person reads them (in English) */
  tools: string[];
  labels: string[];
  /** the same in parts, for the windows and the phone to say in the person's language (./action.ts `actionLabel`) */
  actions: OutwardAction[];
  /** where it was caught; the card may say "held at the network" in small print */
  via?: OutwardVia;
  createdAt: number;
  /** the whole countdown, and what was left of it when this was sent (each device counts from when it hears it) */
  delayMs: number;
  leftMs: number;
}

export interface OutwardSettled { id: string; threadId: string; botId: string; kind: OutwardKind; outcome: OutwardOutcome; by?: string }

export interface GateOptions {
  /** the countdown's length now (the person's setting, read for each action) */
  delayMs: () => number;
  pending: (h: OutwardHold) => void;
  settled: (s: OutwardSettled) => void;
  newId: () => string;
  now?: () => number;
}

/** What the bot is told instead of the action's answer when it didn't run. */
export function notRunText(kind: OutwardKind, outcome: 'undone' | 'stopped', labels: readonly string[]): string {
  const what = labels.join(', ');
  return outcome === 'undone'
    ? `Not done: the person pressed Undo during the countdown, so ${what} did not run (${kind}). Don't try it again unless they ask you to.`
    : `Not done: the turn was stopped during the countdown, so ${what} did not run (${kind}).`;
}

interface Waiting { hold: OutwardHold; end: (outcome: 'go' | 'undone' | 'stopped', by?: string) => void; timer: ReturnType<typeof setTimeout> }

export interface OutwardGate {
  /**
   * Runs `run` at once when none of `tools` is outward; otherwise only after the countdown ends without Undo. When it
   * doesn't run, `notRun` makes the answer the bot gets. `failed` reads a result that came back as an error.
   */
  hold<T>(who: { threadId: string; botId: string }, tools: readonly string[], run: () => Promise<T>, notRun: (kind: OutwardKind, outcome: 'undone' | 'stopped', labels: string[]) => T, failed?: (r: T) => boolean): Promise<T>;
  /** The same for an action the caller has already found outward (a shell command, a web page's tool, a Telegram post); null runs at once. */
  holdAs<T>(who: { threadId: string; botId: string }, spec: OutwardSpec | null, run: () => Promise<T>, notRun: (kind: OutwardKind, outcome: 'undone' | 'stopped', labels: string[]) => T, failed?: (r: T) => boolean, o?: HoldOptions): Promise<T>;
  /** The person's Undo: true when it was still counting down (it then never runs), false when it had already gone. */
  undo(id: string, by?: string): boolean;
  /**
   * The program that asked gave up during the countdown (it hung up, or its own timeout came first): nothing was sent,
   * so it settles `stopped`, by `program` unless said otherwise. True when it was still counting down.
   */
  cancel(id: string, by?: string): boolean;
  /** A chat's turn was stopped: whatever it was counting down never runs. */
  stopThread(threadId: string): void;
  list(): OutwardHold[];
  /** Quitting: nothing waiting runs. */
  stop(): void;
}

export interface HoldOptions {
  /** told the hold's id as its countdown starts (the network hold cancels by it when the program hangs up) */
  held?: (id: string) => void;
}

export function createOutwardGate(o: GateOptions): OutwardGate {
  const now = o.now ?? Date.now;
  const waiting = new Map<string, Waiting>();
  const left = (h: OutwardHold): OutwardHold => ({ ...h, leftMs: Math.max(0, h.createdAt + h.delayMs - now()) });

  const gate: OutwardGate = {
    hold: (who, tools, run, notRun, failed) => gate.holdAs(who, toolsSpec(tools), run, notRun, failed),
    async holdAs(who, spec, run, notRun, failed, opts) {
      if (!spec) return run();
      const { kind } = spec;
      const delayMs = Math.max(0, o.delayMs());
      const hold: OutwardHold = {
        id: o.newId(), threadId: who.threadId, botId: who.botId, kind, tools: [...spec.tools], labels: [...spec.labels],
        actions: spec.actions.map((a) => ({ ...a })), ...(spec.via ? { via: spec.via } : {}), createdAt: now(), delayMs, leftMs: delayMs,
      };
      const settle = (outcome: OutwardOutcome, by?: string) => o.settled({ id: hold.id, threadId: hold.threadId, botId: hold.botId, kind, outcome, ...(by ? { by } : {}) });
      const ended = await new Promise<{ outcome: 'go' | 'undone' | 'stopped'; by?: string }>((resolve) => {
        const end = (outcome: 'go' | 'undone' | 'stopped', by?: string) => {
          const w = waiting.get(hold.id);
          if (!w) return;
          clearTimeout(w.timer);
          waiting.delete(hold.id);
          resolve({ outcome, by });
        };
        waiting.set(hold.id, { hold, end, timer: setTimeout(() => end('go'), delayMs) });
        opts?.held?.(hold.id);
        o.pending(hold);
      });
      if (ended.outcome !== 'go') {
        settle(ended.outcome, ended.by);
        return notRun(kind, ended.outcome, hold.labels);
      }
      try {
        const r = await run();
        settle(failed?.(r) ? 'failed' : 'done');
        return r;
      } catch (e) {
        settle('failed');
        throw e;
      }
    },
    undo(id, by) {
      const w = waiting.get(id);
      if (!w) return false;
      w.end('undone', by);
      return true;
    },
    cancel(id, by = 'program') {
      const w = waiting.get(id);
      if (!w) return false;
      w.end('stopped', by);
      return true;
    },
    stopThread(threadId) {
      for (const w of [...waiting.values()]) if (w.hold.threadId === threadId) w.end('stopped');
    },
    list: () => [...waiting.values()].map((w) => left(w.hold)),
    stop() {
      for (const w of [...waiting.values()]) w.end('stopped');
    },
  };
  return gate;
}
