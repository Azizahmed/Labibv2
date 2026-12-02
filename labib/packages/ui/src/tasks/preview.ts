/**
 * My tasks in the window's preview (apps/desktop's mock gateway): the same task book the computer runs (@labib/tasks),
 * in memory, as the computer's owner, seeded with the reference's list (done, in progress, to do; subtasks; a task that
 * waits on another; a bot's own work) and two tasks bots captured, waiting for Keep or Dismiss. The seed is written in
 * the interface's language the first time the list is read.
 */
import type { MethodParams, MethodResult, Task, TaskSyncState } from '@appubot/protocol';
import { TaskBook, addDays, dayKey, type TaskViewer } from '@labib/tasks';

type Lang = 'en' | 'ar';
const owner: TaskViewer = { kind: 'person', admin: true };

const W = {
  en: {
    social: 'Social campaign', website: 'Website assets', landing: 'Landing page', about: 'About page', mobile: 'Mobile assets',
    research: 'Market research analysis', bench: 'Competitor benchmarking', benchSub: 'Pricing table of five rivals',
    brand: 'Brand positioning strategy', brandA: 'Interview three customers', brandB: 'Draft the positioning statement',
    contract: 'Send the signed contract to Noura', contractNotes: 'She asked for it in the Ledger chat before Thursday.',
    bill: 'Pay the electricity bill', istimara: 'Renew the car registration (Istimara)', flights: 'Book flights for the Riyadh trip',
    meeting: 'Meeting with Mohammed Alshukra', bank: 'Call the bank about the card', standup: 'Team stand-up', review: 'Review the quarterly report',
    design: 'Design', pmm: 'PMM', web: 'Web', content: 'Content', agent: 'Agent',
  },
  ar: {
    social: 'حملة التواصل الاجتماعي', website: 'أصول الموقع', landing: 'الصفحة الرئيسية', about: 'صفحة «من نحن»', mobile: 'أصول تطبيق الجوال',
    research: 'تحليل أبحاث السوق', bench: 'مقارنة المنافسين', benchSub: 'جدول أسعار خمسة منافسين',
    brand: 'استراتيجية تموضع العلامة', brandA: 'مقابلة ثلاثة عملاء', brandB: 'صياغة بيان التموضع',
    contract: 'إرسال العقد الموقّع إلى نورة', contractNotes: 'طلبته في محادثة Ledger قبل الخميس.',
    bill: 'سداد فاتورة الكهرباء', istimara: 'تجديد استمارة السيارة', flights: 'حجز رحلة الرياض',
    meeting: 'اجتماع مع محمد الشكرة', bank: 'الاتصال بالبنك بشأن البطاقة', standup: 'اجتماع الفريق اليومي', review: 'مراجعة التقرير الربعي',
    design: 'التصميم', pmm: 'التسويق', web: 'الويب', content: 'المحتوى', agent: 'وكيل',
  },
} as const;

export interface PreviewTaskIds { appu: string; ledger: string; office: string; officeChat: string; ledgerChat: string }

function seed(book: TaskBook, ids: PreviewTaskIds, lang: Lang): void {
  const w = W[lang];
  const today = dayKey(new Date());
  const add = (input: Parameters<TaskBook['add']>[0]) => book.add(input, owner);
  add({ title: w.social, status: 'done', priority: 'low', team: w.design, due: addDays(today, -6) });
  const site = add({ title: w.website, status: 'done', priority: 'urgent', team: w.pmm, due: addDays(today, -3) });
  add({ title: w.landing, parentId: site.id, priority: 'normal', team: w.design });
  add({ title: w.about, parentId: site.id, priority: 'high', team: w.web });
  add({ title: w.mobile, status: 'done', priority: 'normal', team: w.design, due: addDays(today, -1) });
  add({ title: w.research, status: 'in_progress', priority: 'high', team: w.agent, assignee: { kind: 'bot', id: ids.appu }, due: addDays(today, 2), start: addDays(today, -2) });
  const bench = add({ title: w.bench, status: 'in_progress', priority: 'normal', team: w.pmm, due: addDays(today, 4) });
  add({ title: w.benchSub, parentId: bench.id, priority: 'normal' });
  const brand = add({ title: w.brand, status: 'in_progress', priority: 'urgent', team: w.content, due: addDays(today, 9), blockedBy: [bench.id] });
  add({ title: w.brandA, parentId: brand.id, priority: 'high' });
  add({ title: w.brandB, parentId: brand.id, priority: 'normal' });
  book.add({ title: w.contract, notes: w.contractNotes, priority: 'high', due: addDays(today, 1) }, { kind: 'bot', botId: ids.office, manager: true }, { threadId: ids.officeChat });
  book.add({ title: w.bill, due: today }, { kind: 'bot', botId: ids.ledger, manager: false }, { threadId: ids.ledgerChat });
  add({ title: w.istimara, priority: 'high', due: addDays(today, -2) });
  add({ title: w.flights, priority: 'normal', due: addDays(today, 5) });
  // round 2's findings: tasks with a time, and meetings with a length (the week view places them at their hours)
  book.add({ title: w.meeting, due: addDays(today, 1), time: '17:00', duration: 60 }, { kind: 'bot', botId: ids.ledger, manager: false }, { threadId: ids.ledgerChat });
  add({ title: w.bank, priority: 'high', due: today, time: '10:30' });
  add({ title: w.standup, priority: 'normal', due: today, time: '09:00', duration: 30 });
  add({ title: w.review, priority: 'urgent', due: addDays(today, 2), time: '13:00', duration: 90 });
}

type H = {
  'tasks.list': (p: MethodParams<'tasks.list'>) => MethodResult<'tasks.list'>;
  'tasks.add': (p: MethodParams<'tasks.add'>) => MethodResult<'tasks.add'>;
  'tasks.update': (p: MethodParams<'tasks.update'>) => MethodResult<'tasks.update'>;
  'tasks.remove': (p: MethodParams<'tasks.remove'>) => MethodResult<'tasks.remove'>;
  'tasks.sync.get': () => TaskSyncState;
  'tasks.sync.set': (p: MethodParams<'tasks.sync.set'>) => TaskSyncState;
};

/**
 * `fail(code, message)`: the preview gateway's own error; `changed`: emit `tasks.changed`; `calendars`: the calendars
 * connected in Apps for sync (Google Calendar unless told none). Sync in the preview only remembers the choice.
 */
export function previewTaskHandlers(o: { ids: PreviewTaskIds; lang: () => string; changed: () => void; fail: (code: string, message: string) => Error; empty?: boolean; calendars?: boolean }): H {
  const sync: TaskSyncState = { app: null, apps: o.calendars === false ? [] : [{ slug: 'googlecalendar', name: 'Google Calendar' }] };
  let n = 0;
  const book = new TaskBook([], { newId: () => `task_mock${(++n).toString(36)}`, onChange: () => o.changed() });
  let seeded = !!o.empty;
  const ready = () => { if (!seeded) { seeded = true; seed(book, o.ids, o.lang() === 'ar' ? 'ar' : 'en'); } };
  const run = <T>(fn: () => T): T => {
    try { ready(); return fn(); } catch (e) {
      const err = e as { code?: string; message?: string };
      throw err.code ? o.fail(err.code, err.message ?? '') : e;
    }
  };
  return {
    'tasks.list': (p) => run(() => ({ items: book.list(owner, { dismissed: p?.dismissed ?? false }) })),
    'tasks.add': (p) => run(() => book.add(p, owner)),
    'tasks.update': (p) => run(() => book.update(p.id, p.patch, owner)),
    'tasks.remove': (p) => run(() => ({ ok: true as const, removed: book.remove(p.id, owner) })),
    'tasks.sync.get': () => ({ ...sync }),
    'tasks.sync.set': (p) => {
      if (p.app && !sync.apps.some((a) => a.slug === p.app)) throw o.fail('invalid_params', 'That calendar isn’t connected.');
      sync.app = p.app;
      return { ...sync };
    },
  };
}

export type { Task };
