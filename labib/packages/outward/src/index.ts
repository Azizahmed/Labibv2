/**
 * Outward actions: what a bot does in the person's own accounts that other people see or that can't be taken back
 * (sending a message or an email, posting, paying, deleting). Each one waits a few seconds in the core before it runs
 * while the person's windows and phone count down with Undo (the owner's decision, 2026-12-04). The wait sits where
 * the core runs the bot's tool (`agent.apps.execute`, `agent.connectors.call`), so no window has to be open and no bot
 * can skip it: nothing here takes a call from a bot, and the length is the person's setting.
 *
 * Which tools are outward is read from their names, as Composio's slugs (`GMAIL_SEND_EMAIL`, `SLACK_CHAT_POST_MESSAGE`)
 * and custom connectors' tools (`mail__sendEmail`) spell them: the first verb that says what the tool does decides.
 */

export type OutwardKind = 'send' | 'post' | 'pay' | 'delete';
export const OUTWARD_KINDS: readonly OutwardKind[] = ['send', 'post', 'pay', 'delete'];

/** How a hold ended: it ran (and worked or failed), the person pressed Undo, or the turn was stopped first. */
export type OutwardOutcome = 'done' | 'failed' | 'undone' | 'stopped';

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
  const [app, ...rest] = name.includes('__') ? name.split('__') : [name.split('_')[0] ?? name, name.split('_').slice(1).join('_')];
  const appWords = words(app ?? '').map((w) => w.toLowerCase()).join(' ');
  const what = words(rest.join('_')).map((w) => w.toLowerCase()).join(' ');
  const App = appWords.charAt(0).toUpperCase() + appWords.slice(1);
  return what ? `${App} · ${what}` : App;
}

/** One outward action waiting for its countdown, as the windows and the phone are told of it. */
export interface OutwardHold {
  id: string;
  threadId: string;
  botId: string;
  kind: OutwardKind;
  /** the tools it runs, by name, and as a person reads them */
  tools: string[];
  labels: string[];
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
  /** The person's Undo: true when it was still counting down (it then never runs), false when it had already gone. */
  undo(id: string, by?: string): boolean;
  /** A chat's turn was stopped: whatever it was counting down never runs. */
  stopThread(threadId: string): void;
  list(): OutwardHold[];
  /** Quitting: nothing waiting runs. */
  stop(): void;
}

export function createOutwardGate(o: GateOptions): OutwardGate {
  const now = o.now ?? Date.now;
  const waiting = new Map<string, Waiting>();
  const left = (h: OutwardHold): OutwardHold => ({ ...h, leftMs: Math.max(0, h.createdAt + h.delayMs - now()) });

  return {
    async hold(who, tools, run, notRun, failed) {
      const kind = outwardOf(tools);
      if (!kind) return run();
      const delayMs = Math.max(0, o.delayMs());
      const hold: OutwardHold = {
        id: o.newId(), threadId: who.threadId, botId: who.botId, kind, tools: [...tools], labels: tools.map(toolLabel),
        createdAt: now(), delayMs, leftMs: delayMs,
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
    stopThread(threadId) {
      for (const w of [...waiting.values()]) if (w.hold.threadId === threadId) w.end('stopped');
    },
    list: () => [...waiting.values()].map((w) => left(w.hold)),
    stop() {
      for (const w of [...waiting.values()]) w.end('stopped');
    },
  };
}
