/**
 * The rest of the English the third release check found on the same screens: a routine's folded runs, the approval
 * bar, "Needs you", the Skills panel, Settings › Storage, a tool row's time and a settled turn's header, a team bot's
 * logins, the cloud computer's welcome and the side panel's resize handle. What the core sends in English is said in
 * Arabic (English kept exactly as the core says it), and the screens' sources are read so a literal that comes back
 * fails.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  TRANSLATIONS, addTranslations, botLoginsText, formatTurnHeaderLabel, routineFoldText, setLocale, wantsTo,
} from '@appubot/chat-core';
import type { PermissionRequest } from '@appubot/protocol';
import { refusalText } from '@labib/outward';
import { installTranslations } from '../src/i18n';
import {
  agoWords, botLoginsWords, rosterPreviewWords, durationWords, listWords, routineFoldWords, routineNameWords, showInWords, toolMetaWords, turnHeaderWords, wantsToWords,
} from '../src/appWords';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterEach(() => { setLocale('ar'); });

const RENDERER = join(__dirname, '../../../../apps/desktop/src/renderer/src');
const read = (f: string): string => readFileSync(join(RENDERER, f), 'utf8');
const plain = (s: string): string => s.replace(/[⁨⁩]/g, '');
/** a source without its comments (they may quote the old words) */
const code = (f: string): string => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('a routine’s folded runs', () => {
  const fold = (n: number) => ({ routine: { key: 'r', name: 'Asana check' }, runs: Array.from({ length: n }, (_, i) => ({ promptId: `p${i}`, replyId: `r${i}`, at: 0, reply: '✓' })), lastAt: Date.UTC(2026, 11, 4, 13, 50) });

  it('read “عمل Asana check 14 مرة · آخرها …” in Arabic, the name kept whole', () => {
    const ar = routineFoldWords(fold(14) as never, 'ar');
    expect(plain(ar.label)).toMatch(/^عمل Asana check 14 مرة · آخرها /);
    expect(plain(routineFoldWords(fold(2) as never, 'ar').label)).toMatch(/^عمل Asana check مرتين · /);
    expect(plain(routineFoldWords(fold(5) as never, 'ar').label)).toMatch(/^عمل Asana check 5 مرات · /);
    expect(plain(routineFoldWords(fold(1) as never, 'ar').label)).toMatch(/^عمل Asana check في /);
    expect(ar.a11y).toContain('لا جديد');
    expect(ar.reply).toBe('✓');
  });

  it('stay the core’s words in English', () => {
    setLocale('en');
    expect(routineFoldWords(fold(14) as never, 'en')).toEqual(routineFoldText(fold(14) as never));
    expect(routineFoldWords(fold(14) as never, 'en').label).toMatch(/^Asana check ran 14 times · last /);
    expect(routineNameWords('Routine', 'en')).toBe('Routine');
    setLocale('ar');
    expect(routineNameWords('Routine', 'ar')).toBe('روتين');
  });
});

describe('the approval bar', () => {
  const req = (p: Partial<PermissionRequest>): PermissionRequest => ({ kind: 'execute', title: 'Run', content: [], rawInput: {}, ...p } as PermissionRequest);

  it('says what the bot wants as the phone does', () => {
    expect(wantsToWords(req({ kind: 'execute' }), 'ar')).toBe('ينفّذ أمرا');
    expect(plain(wantsToWords(req({ kind: 'edit', rawInput: { file_path: '/w/invoice.ts' } }), 'ar'))).toBe('يعدّل invoice.ts');
    expect(plain(wantsToWords(req({ kind: 'edit', content: [{ type: 'diff', path: '/w/new.md', oldText: null, newText: 'x' }] as never }), 'ar'))).toBe('ينشئ new.md');
    expect(wantsToWords(req({ kind: 'delete' }), 'ar')).toBe('يحذف ملفا');
    expect(plain(wantsToWords(req({ kind: 'computer', title: 'Click Save' }), 'ar'))).toBe('يستخدم كمبيوترك (click Save)');
    expect(wantsToWords(req({ kind: 'other' as never, title: 'Ask you' }), 'ar')).toBe('يسألك سؤالا');
  });

  it('keeps the core’s English', () => {
    for (const r of [req({ kind: 'execute' }), req({ kind: 'read', rawInput: { path: '/a/b.txt' } }), req({ kind: 'fetch' })]) expect(wantsToWords(r, 'en')).toBe(wantsTo(r));
  });

  it('has no English of its own on the bar', () => {
    const bar = read('features/chat/ApprovalBar.tsx');
    for (const english of ['>Always allow<', 'Allow once<Kbd', 'Reject<Kbd', '"Approval needed"', 'wants to {wantsTo', "'Could not send your answer'", '1 of {requests']) expect(bar).not.toContain(english);
    expect(bar).toContain("t('labib.app.approval.allowOnce')");
  });
});

describe('a settled turn and a tool row', () => {
  it('say the header in Arabic: “عمل لمدة 20 ث”, a stop and an interruption, the core’s refusal too', () => {
    expect(turnHeaderWords({ elapsed: '20s', outcome: 'completed', reason: null }, 'ar')).toBe('عمل لمدة 20 ث');
    expect(turnHeaderWords({ elapsed: '1m 3s', outcome: 'stopped', reason: null }, 'ar')).toBe('توقّف بعد 1 د 3 ث');
    expect(turnHeaderWords({ elapsed: null, outcome: 'completed', reason: null }, 'ar')).toBe('التفاصيل');
    const pool = turnHeaderWords({ elapsed: '9s', outcome: 'interrupted', reason: refusalText('netPoolFull', { n: 64 }) }, 'ar');
    expect(pool).toMatch(/^انقطع بعد 9 ث · بلغ كمبيوترك السحابي/);
    expect(durationWords('850ms', 'ar')).toBe('أقل من ثانية');
    expect(durationWords('4.2s', 'ar')).toBe('4.2 ث');
  });

  it('keep the core’s English header', () => {
    for (const h of [{ elapsed: '20s', outcome: 'completed', reason: null }, { elapsed: '9s', outcome: 'interrupted', reason: 'usage limit reached' }] as const) {
      expect(turnHeaderWords(h, 'en')).toBe(formatTurnHeaderLabel(h));
    }
  });

  it('say a failed or cut-off tool’s tail in Arabic', () => {
    expect(toolMetaWords('Failed', 'ar')).toBe('فشل');
    expect(plain(toolMetaWords('Failed · exit 1', 'ar'))).toBe('فشل · رمز الخروج 1');
    expect(toolMetaWords('Cancelled · 1m 4s elapsed', 'ar')).toBe('أُلغي · مضت 1 د 4 ث');
    expect(toolMetaWords('Cancelled · 4s elapsed', 'en')).toBe('Cancelled · 4s elapsed');
  });

  it('have no English of their own on the trail and the rows', () => {
    const trail = read('features/chat/WorkTrail.tsx');
    expect(trail).not.toMatch(/'Hide the work'|'Show the work'|formatTurnHeaderLabel\(|>Thinking…<|\|\| 'Thinking'/);
    const row = read('features/chat/ToolRow.tsx');
    expect(row).not.toMatch(/\/> elapsed<|<span>Thinking<\/span>|text-left/);
  });
});

describe('the Skills tab and Storage', () => {
  it('say how long ago in Arabic', () => {
    const now = Date.UTC(2026, 11, 4, 12);
    expect(agoWords(now - 10_000, now, 'ar')).toBe('الآن');
    expect(agoWords(now - 5 * 60_000, now, 'ar')).toBe('منذ 5 د');
    expect(agoWords(now - 4 * 86_400_000, now, 'ar')).toBe('منذ 4 ي');
    setLocale('en');
    expect(agoWords(now - 5 * 60_000, now, 'en')).toBe('5m ago');
    expect(agoWords(now - 10_000, now, 'en')).toBe('just now');
  });

  it('say Show in Finder with the app’s name kept', () => {
    expect(plain(showInWords('Show in Finder', 'ar'))).toBe('عرض في Finder');
    expect(showInWords('Show in folder', 'ar')).toBe('عرض في المجلد');
    expect(showInWords('Show in Finder', 'en')).toBe('Show in Finder');
  });

  it('have no English of their own', () => {
    const skills = read('features/skills/SkillsPanel.tsx');
    for (const english of ['Teach a task', "label: 'Taught'", "label: 'Built-in'", "label: 'Written'", 'No skills yet', 'No agent selected', '>Updated {', 'text-left']) expect(skills).not.toContain(english);
    expect(read('features/skills/SkillDialog.tsx')).not.toMatch(/>Taught<|>Built-in</);
    const storage = read('features/settings/sections/Storage.tsx');
    for (const english of ['aren’t counted', 'Clean up now', "'Files in chats'", "'Forever'", "'under 1%'", 'Cleaned {', 'title="Keep"', "'Couldn’t clean up'"]) expect(storage).not.toContain(english);
    // the figure and the part sizes keep "1.6 GB" in their own order in Arabic
    expect(storage.match(/dir="ltr"/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('a team bot’s logins, the header and the thread rows', () => {
  it('say whose logins in Arabic, the email kept whole', () => {
    expect(botLoginsWords('shared', undefined, 'ar')).toBe('يستخدم تسجيلات دخول الفريق');
    expect(plain(botLoginsWords('own', { email: 'ada@acme.com' }, 'ar'))).toBe('يستخدم تسجيلات دخول ada@acme.com');
    expect(botLoginsWords('own', undefined, 'ar')).toBe('لا يستخدم تسجيلات دخول أحد بعد');
    expect(botLoginsWords('own', { email: 'ada@acme.com' }, 'en')).toBe(botLoginsText('own', { email: 'ada@acme.com' }));
    expect(read('features/bots/BotPanel.tsx')).not.toContain('botLoginsText(');
  });

  it('say a bot row’s own words in Arabic, its last message and job as they were written', () => {
    expect(rosterPreviewWords({ job: 'Books' }, undefined, 'needs-you')).toBe('يحتاج إليك…');
    expect(rosterPreviewWords({ job: '' }, undefined, 'working')).toBe('يعمل…');
    expect(rosterPreviewWords({ job: '' }, undefined, 'rest' as never)).toBe('بدء المحادثة');
    expect(rosterPreviewWords({ job: 'Keeps the books' }, undefined, 'rest' as never)).toBe('Keeps the books');
    setLocale('en');
    expect(rosterPreviewWords({ job: 'Books' }, undefined, 'needs-you')).toBe('Needs you…');
    expect(rosterPreviewWords({ job: '' }, undefined, 'rest' as never)).toBe('Say hi');
    setLocale('ar');
    expect(read('components/layout/Sidebar.tsx')).not.toContain('{rosterPreview(');
  });

  it('say Needs you by AppuBot’s own key wherever a thread waits', () => {
    for (const f of ['components/layout/Sidebar.tsx', 'features/chat/ThreadSwitcher.tsx', 'features/chat/ChatHeader.tsx']) {
      expect(read(f), f).not.toMatch(/"Needs you"|>Needs you</);
    }
    expect(read('features/chat/ChatHeader.tsx')).not.toMatch(/Something went wrong|'Hide details'|'Agent details'/);
    expect(read('features/chat/ThreadSwitcher.tsx')).not.toMatch(/'No messages yet'|"Rename thread"|"Delete thread"/);
    expect(read('features/chat/RoutineLines.tsx')).not.toMatch(/routineFoldText\(|'Hide' : 'Show'/);
  });

  it('list names the Arabic way', () => {
    expect(plain(listWords(['Ada', 'Ben', 'Cy'], 'and', 'ar'))).toBe('Ada، Ben وCy');
    expect(plain(listWords(['Ada', 'Ben'], 'or', 'ar'))).toBe('Ada أو Ben');
    setLocale('en');
    expect(listWords(['Ada', 'Ben', 'Cy'], 'and', 'en')).toBe('Ada, Ben and Cy');
  });
});

describe('the cloud computer’s welcome and the side panel’s edge', () => {
  it('has no English of its own', () => {
    const welcome = code('features/cloud/CloudWelcome.tsx');
    for (const english of ['"You’re all set"', '"Where should your bots work?"', '"Most people pick this"', '"Only in the cloud"', '"Get the phone app"', '>Start chatting<', '>With their<', "'Pick an agent'", 'Nothing is deleted from your', "'Moving…'", '>Done<', 'text-left', 'text-right', ' right-4 ']) {
      expect(welcome, english).not.toContain(english);
    }
  });

  it('puts the side panel’s resize handle on its inner edge in either direction', () => {
    const handle = read('components/layout/ResizeHandle.tsx');
    expect(handle).not.toMatch(/'-left-1'|'-right-1'/);
    expect(read('components/layout/RightPanel.tsx')).toContain('<ResizeHandle side="start"');
    expect(read('components/layout/Sidebar.tsx')).toContain('<ResizeHandle side="end"');
  });
});
