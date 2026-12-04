// LABIB: the agent library in the preview (labib/packages/ui/src/library, agentHealth).
//
// ?library=agent   opens New agent on its two ways in (Start from scratch, Browse the library)
// ?library=health  Ledger as if hired from the library: it needs Gmail and Jadawel (Jadawel not connected) and its
//                  monthly routine missed the 1st, so its chat shows the health notice
//
// The agent builder (Start from scratch) gets a scripted reply instead of the usual one: a question on the person's
// first answer, the draft on the second (or on "Draft it now"), in the language its instructions ask for.
import { type Message, type Routine, type Snapshot } from '@appubot/protocol';
import type { MockGateway } from './MockGateway';
import { IDS } from './mockIds';

export type LibraryOption = 'agent' | 'health';

export const mockLibraryOption = (): LibraryOption | undefined => {
  const v = new URLSearchParams(location.search).get('library');
  return v === 'agent' || v === 'health' ? v : undefined;
};

const DAY = 86_400_000;

/** `?library=health`: Ledger carries a template, needs an app that isn't connected, and has a routine that missed its time. */
export function seedLibraryPreview(db: Snapshot): void {
  if (mockLibraryOption() !== 'health') return;
  const now = Date.now();
  db.bots = db.bots.map((b) => (b.id === IDS.ledger ? { ...b, template: { id: 'creator-invoice-chaser', apps: ['gmail', 'jadawel'] } } : b));
  const missed: Routine = {
    id: 'rt_ledger_monthly', botId: IDS.ledger, name: 'Monthly invoice round',
    prompt: 'List the invoices due this month and draft a polite reminder for each overdue one.',
    // the 1st of every month at 10:00; the last run was well before the last 1st
    schedule: '0 10 1 * *', enabled: true, deliverTo: 'notify', lastRunAt: now - 45 * DAY, nextRunAt: now + 27 * DAY,
    createdAt: now - 90 * DAY, updatedAt: now - 90 * DAY,
  };
  // the seed's weekly routine says it ran a week ago, which can be before its last Monday: here it ran on time, so
  // the notice shows only what this switch is about
  db.routines = [...db.routines.map((r) => (r.botId === IDS.ledger ? { ...r, lastRunAt: now - 60_000 } : r)), missed];
}

const isBuilder = (instructions: string): boolean => instructions.includes('```labib-agent');

const QUESTION = {
  en: 'Got it. Which apps should it use, and when do you want to hear from it: every morning, once a week, or only when you ask?',
  ar: 'تمام. أي تطبيقات يستخدم، ومتى تحب أن يكلّمك: كل صباح، أو مرة في الأسبوع، أو فقط حين تطلب؟',
};

const DRAFT = {
  en: {
    lead: 'Here is a first draft. Change anything you like before you hire it.',
    json: {
      name: 'Sanad', role: 'Keeps your week in order: calendar, inbox and follow-ups',
      instructions: ['Start each workday with what is on the calendar and what needs a reply.', 'Draft replies in my tone; I read and send them myself.', 'Nothing is sent, booked or deleted without my yes.'],
      skills: ['day-ahead', 'email-draft'],
      knowledge: ['My workweek is Sunday to Thursday.', 'Meetings before 9:00 are not welcome.'],
      routines: [
        { when: 'workdays 07:30', name: 'Morning brief', what: 'Read today\'s calendar and the unread mail, and give me a short brief with draft replies for the easy ones.' },
        { when: 'weekly thu 16:00', name: 'Week wrap-up', what: 'List what is still open from this week and what next week starts with.' },
      ],
      apps: ['gmail', 'googlecalendar'],
    },
  },
  ar: {
    lead: 'هذه مسودة أولى. غيّر ما تشاء قبل أن توظّفه.',
    json: {
      name: 'سند', role: 'يرتّب أسبوعك: التقويم والبريد والمتابعات',
      instructions: ['ابدأ كل يوم عمل بما في التقويم وما يحتاج ردًا.', 'اكتب مسودات الردود بأسلوبي، وأنا أقرؤها وأرسلها بنفسي.', 'لا يُرسل شيء ولا يُحجز ولا يُحذف إلا بموافقتي.'],
      skills: ['day-ahead', 'email-draft'],
      knowledge: ['أسبوع عملي من الأحد إلى الخميس.', 'لا أحب الاجتماعات قبل التاسعة صباحًا.'],
      routines: [
        { when: 'workdays 07:30', name: 'موجز الصباح', what: 'اقرأ تقويم اليوم والبريد غير المقروء، وأعطني موجزًا قصيرًا مع مسودات ردود للسهل منها.' },
        { when: 'weekly thu 16:00', name: 'ختام الأسبوع', what: 'اذكر ما بقي مفتوحًا من هذا الأسبوع وما يبدأ به الأسبوع القادم.' },
      ],
      apps: ['gmail', 'googlecalendar'],
    },
  },
};

/**
 * Answers a message to the agent builder with its scripted reply, streamed like any other; false for any other bot
 * (the usual reply runs instead).
 */
export function mockBuilderRun(g: MockGateway, threadId: string, messageId: string, userText: string): boolean {
  const t = g.db.threads.find((x) => x.id === threadId);
  const b = t && g.db.bots.find((x) => x.id === t.botId);
  if (!b || !isBuilder(b.instructions)) return false;
  const lang = b.instructions.includes('Speak Arabic') ? 'ar' : 'en';
  const asked = (g.messages[threadId] ?? []).filter((m) => m.role === 'user').length;
  const draftNow = /draft it now|اكتب المسودة/i.test(userText);
  const text = asked <= 1 && !draftNow
    ? QUESTION[lang]
    : `${DRAFT[lang].lead}\n\n\`\`\`labib-agent\n${JSON.stringify(DRAFT[lang].json, null, 1)}\n\`\`\``;
  const words = text.match(/\S+\s*|\s+/g) ?? [text];
  const at = Date.now();
  const created: Message = { id: messageId, threadId, role: 'agent', parts: [], status: 'streaming', via: 'desktop', createdAt: at, updatedAt: at };
  let ms = 300;
  const steps: [number, () => void][] = [[ms, () => g.addMessage(created)]];
  for (const w of words) { ms += 12; steps.push([ms, () => g.delta(threadId, messageId, 0, 'text', w)]); }
  steps.push([ms + 100, () => {
    g.completeMessage(threadId, messageId, 'complete', 'end_turn');
    g.patchThread(threadId, { status: 'idle' });
  }]);
  g.runs.start(threadId, steps, () => {
    if (!g.findMessage(threadId, messageId)) g.addMessage(created);
    g.completeMessage(threadId, messageId, 'cancelled', 'cancelled');
    g.patchThread(threadId, { status: 'idle' });
  });
  return true;
}
