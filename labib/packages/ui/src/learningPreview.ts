/**
 * Learning in the window's preview (AppuBot's `dev/mockHandlers.ts` and `dev/mockMessages.ts`): nothing learned yet, or
 * with `?learning=1` a lesson, a skill and a change to a skill that wait, some kept ones and a few weeks of corrections,
 * with Keep, Edit, Discard and Undo working on them in memory.
 */
import type { LearnedItem, LearningState, MethodParams, MethodResult, Part } from '@appubot/protocol';

const DAY = 24 * 60 * 60_000;

/** whether the preview was opened with things learned (`?learning=1`) */
export const previewLearns = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).get('learning') === '1';

const samples = (botId: string, now: number): LearnedItem[] => [
  {
    id: 'learn_p1', botId, kind: 'memory', status: 'waiting', text: 'يراجع المجموع مع كشف الحساب قبل إرسال الفاتورة',
    quote: 'لا، نسيت تراجع المجموع مع الكشف', signals: ['correction'], createdAt: now - 60_000,
  },
  {
    id: 'learn_p2', botId, kind: 'skill', status: 'waiting', text: 'monthly-close: Closes the month in the ledger', skill: 'monthly-close', signals: [], createdAt: now - 120_000,
    proposal: { description: 'Closes the month in the ledger', body: '1. Open the ledger\n2. Export the trial balance\n3. Check it against the bank statement\n4. Email it to finance', before: { description: 'Closes the month in the ledger', body: '1. Open the ledger\n2. Export the trial balance\n3. Email it to finance' } },
  },
  { id: 'learn_p3', botId, kind: 'memory', text: 'Prefers the summary first, then the details', signals: ['preference'], createdAt: now - 2 * DAY },
  { id: 'learn_p4', botId, kind: 'memory', text: 'يفضّل الردود باللهجة السعودية', signals: ['preference'], createdAt: now - 5 * DAY },
];

type Handlers = { [M in 'learning.get' | 'learning.update' | 'learning.undo' | 'learning.keep' | 'learning.discard']: (p: MethodParams<M>) => MethodResult<M> };

export function previewLearningHandlers(botId: string): Handlers {
  const now = Date.now();
  let items = previewLearns() ? samples(botId, now) : [];
  let enabled = true;
  const learn = new Map<string, boolean>();
  const state = (id?: string): LearningState => ({
    enabled, items: items.filter((i) => !id || i.botId === id),
    ...(id ? { bot: { id, learn: learn.get(id) ?? true } } : {}),
    ...(id === botId && items.length ? { corrections: Array.from({ length: 8 }, (_, i) => ({ start: now - (8 - i) * 7 * DAY, requests: 40 + i, corrected: i < 7 ? 6 : 3 })) } : {}),
  });
  const change = (id: string, to: (i: LearnedItem) => LearnedItem): LearnedItem => {
    items = items.map((i) => (i.id === id ? to(i) : i));
    return items.find((i) => i.id === id) ?? { id, botId, kind: 'memory', text: '', signals: [], createdAt: now, undoneAt: Date.now() };
  };
  return {
    'learning.get': (p) => (p?.id ? { enabled, items: items.filter((i) => i.id === p.id) } : state(p?.botId)),
    'learning.update': (p) => { if (p.enabled !== undefined) enabled = p.enabled; if (p.botId && p.learn !== undefined) learn.set(p.botId, p.learn); return state(p.botId); },
    'learning.undo': (p) => ({ ok: true, item: change(p.id, (i) => ({ ...i, undoneAt: Date.now() })), removed: true }),
    'learning.keep': (p) => ({ ok: true, item: change(p.id, ({ status: _s, proposal: _p, ...i }) => ({ ...i, ...(p.text && i.kind === 'memory' ? { text: p.text } : {}) })) }),
    'learning.discard': (p) => ({ ok: true, item: change(p.id, ({ proposal: _p, ...i }) => ({ ...i, status: 'discarded', undoneAt: Date.now() })) }),
  };
}

/** the chat's lines for those that wait, and one that is kept (none without `?learning=1`) */
export function previewLearnedParts(): Part[] {
  if (!previewLearns()) return [];
  const [lesson, skill, kept] = samples('', 0) as [LearnedItem, LearnedItem, LearnedItem];
  const line = (text: string, learned: NonNullable<Extract<Part, { type: 'system' }>['learned']>): Part => ({ type: 'system', level: 'info', text, learned });
  return [
    line(`Learned: ${kept.text}`, { id: kept.id }),
    line(`Suggested lesson: ${lesson.text}`, { id: lesson.id, status: 'waiting', quote: lesson.quote }),
    line(`Suggested skill: ${skill.text}`, { id: skill.id, status: 'waiting', skill: skill.skill }),
  ];
}
