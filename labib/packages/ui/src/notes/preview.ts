/**
 * Notes in the window's preview (apps/desktop's mock gateway): the same note book the computer runs (@labib/notes), in
 * memory, as the computer's owner, seeded the first time the list is read with notes in the window's language: a
 * meeting with a checklist and a callout, a note in the other language, one with a table, code and math, and one a bot
 * made. `?notes=empty` starts with none; `?notes=long` adds a long note (the memory check).
 */
import type { MethodParams, MethodResult } from '@appubot/protocol';
import { NoteBook, type NoteViewer } from '@labib/notes';

type Lang = 'en' | 'ar';
const owner: NoteViewer = { kind: 'person', admin: true };
const DAY = 86_400_000;

const SEED = {
  en: [
    { title: 'Team meeting — budget review', tags: ['Meeting'], ago: 0.1, body: '## Agenda\n- [x] Q1 numbers\n- [ ] Marketing spend\n- [ ] Hiring plan\n\n> [!tip] Decision\n> Keep the travel budget as it is until March.\n\n**Next:** Noura sends the revised sheet by *Thursday*.' },
    { title: 'Ideas for the website', tags: ['Ideas'], ago: 1.2, body: 'A cleaner landing page:\n\n1. One sentence on what Labib does\n2. A short video of a bot at work\n3. Prices in SAR\n\n---\n\nSee [the reference site](https://example.com).' },
    { title: 'Pricing table and formula', tags: ['Work'], ago: 4, body: '| Plan | Price | Bots |\n|---|---|---|\n| Personal | 49 SAR | 3 |\n| Team | 199 SAR | 20 |\n\nThe yearly price is $p_y = 12 \\times p_m \\times 0.8$.\n\n```js\nconst yearly = (m) => 12 * m * 0.8;\n```' },
    { title: 'ملاحظات الاجتماع مع العميل', tags: ['Meeting'], ago: 6, body: '## النقاط\n- طلب العميل نسخة عربية كاملة\n- [ ] إرسال العرض قبل الأحد\n\n> [!note] ملاحظة\n> يفضّل التواصل عبر البريد.' },
  ],
  ar: [
    { title: 'اجتماع الفريق — مراجعة الميزانية', tags: ['اجتماع'], ago: 0.1, body: '## البنود\n- [x] أرقام الربع الأول\n- [ ] مصروفات التسويق\n- [ ] خطة التوظيف\n\n> [!tip] القرار\n> تبقى ميزانية السفر كما هي حتى مارس.\n\n**التالي:** ترسل نورة الجدول المعدّل يوم *الخميس*.' },
    { title: 'أفكار للموقع', tags: ['أفكار'], ago: 1.2, body: 'صفحة رئيسية أوضح:\n\n1. جملة واحدة عمّا يفعله لبيب\n2. مقطع قصير لوكيل يعمل\n3. الأسعار بالريال\n\n---\n\nانظر [الموقع المرجعي](https://example.com).' },
    { title: 'جدول الأسعار والمعادلة', tags: ['عمل'], ago: 4, body: '| الباقة | السعر | الوكلاء |\n|---|---|---|\n| شخصية | 49 ريال | 3 |\n| فريق | 199 ريال | 20 |\n\nالسعر السنوي $p_y = 12 \\times p_m \\times 0.8$.\n\n```js\nconst yearly = (m) => 12 * m * 0.8;\n```' },
    { title: 'Client call notes', tags: ['اجتماع'], ago: 6, body: '## Points\n- The client wants a full Arabic version\n- [ ] Send the proposal before Sunday\n\n> [!note] Note\n> Email is preferred.' },
  ],
} as const;

const BOT_NOTE = {
  en: { title: 'Summary: competitor prices', body: 'I compared five competitors:\n\n- Two charge per seat\n- Three charge per bot\n\nThe median is **120 SAR** a month.', tags: ['Research'] },
  ar: { title: 'ملخص: أسعار المنافسين', body: 'قارنتُ خمسة منافسين:\n\n- اثنان يحاسبان لكل مستخدم\n- ثلاثة يحاسبون لكل وكيل\n\nالوسيط **120 ريالًا** شهريًا.', tags: ['بحث'] },
} as const;

/** a long note (about 2,000 lines of mixed blocks), for the memory check */
export function longNoteBody(lines = 2000): string {
  const out: string[] = [];
  for (let i = 0; out.length < lines; i++) {
    out.push(`## Section ${i + 1} — القسم ${i + 1}`, '', `Paragraph ${i + 1}: notes from the review, with **bold**, *italic* and \`code\`.`, 'فقرة عربية تشرح القرار وما يليه من خطوات للفريق.', `- [ ] Follow up ${i + 1}`, `- Point ${i + 1}`, '');
  }
  return out.slice(0, lines).join('\n');
}

type H = {
  'notes.list': (p: MethodParams<'notes.list'>) => MethodResult<'notes.list'>;
  'notes.get': (p: MethodParams<'notes.get'>) => MethodResult<'notes.get'>;
  'notes.add': (p: MethodParams<'notes.add'>) => MethodResult<'notes.add'>;
  'notes.update': (p: MethodParams<'notes.update'>) => MethodResult<'notes.update'>;
  'notes.remove': (p: MethodParams<'notes.remove'>) => MethodResult<'notes.remove'>;
};

/** `fail(code, message)`: the preview gateway's own error; `changed`: emit `notes.changed`; `botId`: the bot whose note it is */
export function previewNoteHandlers(o: { botId: string; botChat: string; lang: () => string; changed: (id: string) => void; fail: (code: string, message: string) => Error; empty?: boolean; long?: boolean }): H {
  let n = 0;
  let clock = Date.now() - 7 * DAY;
  let seeding = false;
  // while seeding, the notes take the days they are dated; after it, the real time
  const book = new NoteBook([], { newId: () => `note_mock${(++n).toString(36)}`, now: () => (seeding ? ++clock : Math.max(Date.now(), ++clock)), onChange: (id) => o.changed(id) });
  let seeded = !!o.empty;
  const ready = () => {
    if (seeded) return;
    seeded = true;
    seeding = true;
    const lang: Lang = o.lang() === 'ar' ? 'ar' : 'en';
    const now = Date.now();
    const seeds = [...SEED[lang]].reverse();
    for (const s of seeds) {
      clock = now - s.ago * DAY;
      book.add({ title: s.title, body: s.body, tags: [...s.tags] }, owner);
    }
    clock = now - 2.5 * DAY;
    book.add({ ...BOT_NOTE[lang], tags: [...BOT_NOTE[lang].tags] }, { kind: 'bot', botId: o.botId }, { threadId: o.botChat });
    if (o.long) { clock = now - 0.05 * DAY; book.add({ title: lang === 'ar' ? 'ملاحظة طويلة' : 'A long note', body: longNoteBody(), tags: ['Long'] }, owner); }
    clock = now;
    seeding = false;
  };
  const run = <T>(fn: () => T): T => {
    try { ready(); return fn(); } catch (e) {
      const err = e as { code?: string; message?: string };
      throw err.code ? o.fail(err.code, err.message ?? '') : e;
    }
  };
  return {
    'notes.list': (p) => run(() => book.list(owner, { ...(p?.query ? { query: p.query } : {}), ...(p?.tag ? { tag: p.tag } : {}) })),
    'notes.get': (p) => run(() => book.get(p.id, owner)),
    'notes.add': (p) => run(() => book.add(p ?? {}, owner)),
    'notes.update': (p) => run(() => book.update(p.id, p.patch, owner, p.base)),
    'notes.remove': (p) => run(() => { book.remove(p.id, owner); return { ok: true as const }; }),
  };
}
