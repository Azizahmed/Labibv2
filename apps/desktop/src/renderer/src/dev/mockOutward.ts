/**
 * LABIB: a bot's outward actions in the preview (labib/packages/outward): the same countdown gate the core runs, its
 * events on the mock's bus. `?outward=send|post|pay|delete` has a bot start one a moment after the window opens (the
 * length is the settings' `undoSeconds`; `&undo=30` sets it), so the notice, Undo and what it became can be seen.
 * `?outward=shell|web|click|telegram` does the same for a shell command, a web page's tool, a click on a page's Send
 * button and a reply into a Telegram group; `?outward=all` starts one of each kind of path at once.
 * `?fullaccess=panel|menu|settings|hire` shows the warning under Full access for an engine whose commands skip the
 * countdown: Ledger (on Codex) switched to Full access in its panel, its permission menu open, Settings' default for new
 * agents on Codex and Full access, and the New agent page (the shots script walks it to its approvals).
 */
import { actionSpec, clickSpec, commandSpec, createOutwardGate, toolsSpec, type OutwardGate, type OutwardSpec } from '@labib/outward';
import { newId } from '@appubot/protocol';
import type { MockGateway } from './MockGateway';
import { IDS } from './mockIds';
import { setState, ui } from '../lib/store';
import { openBot } from '../lib/actions';
import { plusActions } from '../features/rail/PlusMenu';

const gates = new WeakMap<MockGateway, OutwardGate>();

export function mockOutwardGate(g: MockGateway): OutwardGate {
  let gate = gates.get(g);
  if (!gate) {
    gate = createOutwardGate({
      delayMs: () => (g.db.settings.undoSeconds ?? 8) * 1000,
      pending: (h) => g.emit('outward.pending', h),
      settled: (e) => g.emit('outward.settled', e),
      newId: () => newId('out'),
    });
    gates.set(g, gate);
  }
  return gate;
}

const TOOLS: Record<string, string> = {
  send: 'GMAIL_SEND_EMAIL', post: 'SLACK_CHAT_POST_MESSAGE', pay: 'STRIPE_CREATE_REFUND', delete: 'GOOGLEDRIVE_DELETE_FILE',
};

// the other paths the core holds, each as the core describes it
const PATHS: Record<string, () => OutwardSpec | null> = {
  shell: () => commandSpec('curl -X POST https://hooks.example.com/services/T0/B0/x -d \'{"text":"Quarter closed"}\''),
  web: () => toolsSpec(['send_message'], 'mail.example.com'),
  click: () => clickSpec('shop.example.com', 'Pay now'),
  telegram: () => actionSpec('send', { app: 'Telegram', verb: 'send', object: 'message', to: 'Sales team' }, 'telegram:send_message'),
};

/** `?outward=…`: Appu sends (or posts, pays, deletes) a moment after the window opens. */
export function mockOutwardOption(g: MockGateway): void {
  const q = new URLSearchParams(location.search);
  const which = q.get('outward') ?? '';
  const tools = which === 'all' ? [TOOLS.send!] : TOOLS[which] ? [TOOLS[which]!] : [];
  const paths = which === 'all' ? ['shell', 'web', 'telegram'] : PATHS[which] ? [which] : [];
  if (!tools.length && !paths.length) return;
  const undo = Number(q.get('undo'));
  if (undo >= 3 && undo <= 30) g.db.settings = { ...g.db.settings, undoSeconds: undo };
  const who = { threadId: IDS.main, botId: IDS.appu };
  setTimeout(() => {
    const gate = mockOutwardGate(g);
    for (const tool of tools) void gate.hold(who, [tool], async () => 'ok', () => 'not run');
    for (const p of paths) void gate.holdAs(who, PATHS[p]!(), async () => 'ok', () => 'not run');
  }, 1200);
}

/** `?outward=`, `?fullaccess=` and `?toasts=same` are about these notices: no agent update offer comes in front of them */
export function quietForNotices(g: MockGateway): void {
  const q = new URLSearchParams(location.search);
  if (!q.get('outward') && !q.get('fullaccess') && q.get('toasts') !== 'same') return;
  g.db.providers = g.db.providers.map((p) => ({ ...p, updateAvailable: false }));
}

/** `?fullaccess=…`: where the Full access warning shows, with Ledger and Settings' default on Codex. */
export function mockFullAccessOption(g: MockGateway): void {
  const which = new URLSearchParams(location.search).get('fullaccess');
  if (!which) return;
  const full = which !== 'menu';
  g.db.bots = g.db.bots.map((b) => (b.id === IDS.ledger && full ? { ...b, modeId: 'agent-full-access' } : b));
  g.db.threads = g.db.threads.map((t) => (t.botId === IDS.ledger && full ? { ...t, modeId: 'bypassPermissions' } : t));
  g.db.settings = { ...g.db.settings, defaultProviderId: 'codex', defaultModeId: 'bypassPermissions' };
  setState({ bots: g.db.bots, threads: g.db.threads, settings: g.db.settings });
  setTimeout(() => {
    if (which === 'settings') return ui.openSettings('general');
    if (which === 'hire') return plusActions.newAgent();
    openBot(IDS.ledger);
    ui.openRight('bot');
  }, 600);
}
