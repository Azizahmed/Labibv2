/**
 * Preview handlers backed by `@labib/meetings`'s `MeetingBook`, seeded with two bilingual meetings for mock mode.
 */
import type { Meeting } from '@appubot/protocol';
import { MeetingBook } from '@labib/meetings';

export function previewMeetingHandlers(o: {
  botId: string;
  botChat?: string;
  changed: (id?: string) => void;
  fail: (code: string, message: string) => Error;
  empty?: boolean;
}) {
  const now = Date.now();
  const seed: Meeting[] = o.empty ? [] : [
    {
      id: 'mtg_preview_budget',
      title: 'Q1 Budget Review',
      mode: 'online',
      status: 'ended',
      language: 'auto',
      botId: o.botId,
      ...(o.botChat ? { threadId: o.botChat } : {}),
      taskIds: [],
      shared: false,
      startedAt: now - 3 * 3600_000,
      endedAt: now - 3 * 3600_000 + 28 * 60_000,
      durationMs: 28 * 60_000,
      summary: [
        '## Summary',
        'Agreed on an initial SAR 40,000 Q1 launch budget and aligned on Thursday as the supplier quote sign-off deadline.',
        '',
        '## Decisions',
        '- Initial budget approved at SAR 40,000.',
        '- Supplier quote must be signed off before Thursday.',
        '',
        '## Action Items',
        '- [ ] Review updated supplier contract — Owner: You — Due: Thursday',
        '- [ ] Draft vendor comparison sheet — Owner: Agent — Due: Wednesday',
      ].join('\n'),
      segments: [
        { id: 's1', atMs: 14_000, speaker: 'others', text: 'We need the supplier quote approved before Thursday so the launch stays on schedule.', lang: 'en' },
        { id: 's2', atMs: 41_000, speaker: 'you', text: 'تمام، نعتمد ميزانية 40 ألف مبدئيا ونجهز الملخص قبل الأربعاء.', lang: 'ar' },
        { id: 's3', atMs: 75_000, speaker: 'others', text: 'Great, please share the vendor comparison sheet once ready.', lang: 'en' },
      ],
      createdAt: now - 3 * 3600_000,
      updatedAt: now - 2 * 3600_000,
    },
    {
      id: 'mtg_preview_product',
      title: 'تخطيط إطلاق المنتج الجديد',
      mode: 'in-person',
      status: 'ended',
      language: 'ar',
      botId: o.botId,
      taskIds: [],
      shared: false,
      startedAt: now - 24 * 3600_000,
      endedAt: now - 24 * 3600_000 + 42 * 60_000,
      durationMs: 42 * 60_000,
      summary: [
        '## الملخص',
        'راجع الفريق جدول الإطلاق التجريبي وحدد أولويات الأسبوع القادم مع التركيز على تجربة المستخدم العربية.',
        '',
        '## القرارات',
        '- بدء الاختبار المغلق يوم الأحد مع 15 عميلا.',
        '',
        '## خطوات العمل',
        '- [ ] تجهيز رسالة الدعوة للاختبار المغلق — المسؤول: أنت — الموعد: السبت',
        '- [ ] إعداد قائمة التحقق للجودة — المسؤول: الوكيل — الموعد: الخميس',
      ].join('\n'),
      segments: [
        { id: 'p1', atMs: 10_000, speaker: 'room', text: 'نبدأ الاختبار المغلق يوم الأحد بإذن الله مع أول دفعة من العملاء.', lang: 'ar' },
        { id: 'p2', atMs: 38_000, speaker: 'room', text: 'نحتاج نركز على وضوح الواجهة العربية وسرعة الردود.', lang: 'ar' },
      ],
      createdAt: now - 24 * 3600_000,
      updatedAt: now - 23 * 3600_000,
    },
  ];

  const book = new MeetingBook(seed, {
    onChange: (id) => o.changed(id),
  });
  const owner = { kind: 'person' as const, admin: true };
  const wrap = <T>(fn: () => T): T => {
    try { return fn(); } catch (e) {
      const err = e as { code?: string; message?: string };
      throw o.fail(err.code ?? 'internal', err.message ?? String(e));
    }
  };

  return {
    'meetings.list': (p?: { query?: string; botId?: string }) => wrap(() => book.list(owner, p ?? {})),
    'meetings.get': (p: { id: string }) => wrap(() => book.get(p.id, owner)),
    'meetings.start': (p?: Parameters<MeetingBook['start']>[0]) => wrap(() => book.start(p ?? {}, owner)),
    'meetings.append': (p: { id: string; segments: Meeting['segments'] }) => wrap(() => book.append(p.id, p.segments, owner)),
    'meetings.finish': (p: { id: string; durationMs?: number; summary?: string }) => wrap(() => book.finish(p.id, p, owner)),
    'meetings.update': (p: { id: string; patch: Parameters<MeetingBook['update']>[1] }) => wrap(() => book.update(p.id, p.patch, owner)),
    'meetings.remove': (p: { id: string }) => wrap(() => { book.remove(p.id, owner); return { ok: true as const }; }),
  };
}
