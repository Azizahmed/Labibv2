/**
 * LABIB: a bot's outward actions in the preview (labib/packages/outward): the same countdown gate the core runs, its
 * events on the mock's bus. `?outward=send|post|pay|delete` has a bot start one a moment after the window opens (the
 * length is the settings' `undoSeconds`; `&undo=30` sets it), so the notice, Undo and what it became can be seen.
 */
import { createOutwardGate, type OutwardGate } from '@labib/outward';
import { newId } from '@appubot/protocol';
import type { MockGateway } from './MockGateway';
import { IDS } from './mockIds';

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

/** `?outward=…`: Appu sends (or posts, pays, deletes) a moment after the window opens. */
export function mockOutwardOption(g: MockGateway): void {
  const q = new URLSearchParams(location.search);
  const tool = TOOLS[q.get('outward') ?? ''];
  if (!tool) return;
  const undo = Number(q.get('undo'));
  if (undo >= 3 && undo <= 30) g.db.settings = { ...g.db.settings, undoSeconds: undo };
  setTimeout(() => {
    void mockOutwardGate(g).hold({ threadId: IDS.main, botId: IDS.appu }, [tool], async () => 'ok', () => 'not run');
  }, 1200);
}

/** `?outward=` and `?toasts=same` are about these notices: no agent update offer comes in front of them */
export function quietForNotices(g: MockGateway): void {
  const q = new URLSearchParams(location.search);
  if (!q.get('outward') && q.get('toasts') !== 'same') return;
  g.db.providers = g.db.providers.map((p) => ({ ...p, updateAvailable: false }));
}
