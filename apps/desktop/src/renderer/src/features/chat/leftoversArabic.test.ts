// LABIB: the rest of the English on the chat's screens in Arabic (release check 6cb8435, after Found A–C): the
// approval bar ("wants to run a command", Allow once, Always allow, Reject), a routine's folded runs ("ran 14 times ·
// last") and the side panel's resize handle, which sat on the panel's outer edge right to left. Rendered in Arabic,
// the bar and the line have no English left but the bot's and the routine's names; English stays as it was.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { PermissionRequest } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { ApprovalBar } from './ApprovalBar';
import { RoutineFoldLine } from './RoutineLines';
import { draggedWidth } from '../../components/layout/ResizeHandle';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterAll(() => { setLocale('en'); });

/** the page's words: no tags, no isolates */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/[⁨⁩]/g, '').replace(/&#x27;/g, '’').replace(/\s+/g, ' ').trim();
const english = (text: string, allowed: string[]) => allowed.reduce((s, a) => s.split(a).join(' '), text).match(/[A-Za-z]{2,}/g) ?? [];

const req: PermissionRequest = {
  id: 'p1', threadId: 't1', botId: 'b1', kind: 'execute', title: 'Run', content: [], rawInput: { command: 'ls' },
  options: [
    { optionId: 'once', kind: 'allow_once', name: 'Allow once' },
    { optionId: 'always', kind: 'allow_always', name: 'Always allow' },
    { optionId: 'no', kind: 'reject_once', name: 'Reject' },
  ],
} as never;
const fold = { kind: 'routine-fold', key: 'f', routine: { key: 'r', name: 'Asana check' }, runs: [1, 2, 3].map((i) => ({ promptId: `p${i}`, replyId: `r${i}`, at: 0, reply: '✓' })), ids: [], index: 0, lastAt: Date.UTC(2026, 11, 4, 13, 50) } as never;

describe('the approval bar', () => {
  it('asks in Arabic: who, what, and its three answers', () => {
    const html = renderToStaticMarkup(createElement(ApprovalBar, { requests: [req, { ...req, id: 'p2' }], botName: 'Labib' }));
    const text = words(html);
    expect(text).toContain('يريد Labib أن ينفّذ أمرًا');
    expect(text).toContain('السماح مرة واحدة');
    expect(text).toContain('السماح دائمًا');
    expect(text).toContain('رفض');
    expect(text).toContain('1 من 2');
    expect(html).toContain('aria-label="مطلوبة موافقتك"');
    // the command itself (ls), the bot's name and the keys (Enter, Ctrl, Esc) are all that stay
    expect(english(text, ['Labib', 'ls', 'Enter', 'Ctrl', 'Esc'])).toEqual([]);
  });

  it('stays as it was in English', () => {
    setLocale('en');
    const text = words(renderToStaticMarkup(createElement(ApprovalBar, { requests: [req], botName: 'Labib' })));
    expect(text).toContain('Labib wants to run a command');
    expect(text).toMatch(/Allow once.*Always allow.*Reject/);
    setLocale('ar');
  });
});

describe('a routine’s folded runs', () => {
  it('read in Arabic, the routine’s name kept whole', () => {
    const html = renderToStaticMarkup(createElement(RoutineFoldLine, { fold, children: () => null }));
    expect(words(html)).toMatch(/عمل Asana check 3 مرات · آخرها/);
    expect(html).toMatch(/aria-label="[^"]*لا جديد[^"]*اعرض المرات"/);
    expect(english(words(html), ['Asana check'])).toEqual([]);
  });
});

describe('the resize handle', () => {
  it('grows the pane toward its outside in either direction', () => {
    // the side panel (its handle on its start edge): left to right it is on the panel's left, so a drag left grows it
    expect(draggedWidth('start', false, 380, -20)).toBe(400);
    // right to left the panel is on the window's left and its start edge on its right: a drag right grows it
    expect(draggedWidth('start', true, 380, 20)).toBe(400);
    // the sidebar (its handle on its end edge)
    expect(draggedWidth('end', false, 280, 20)).toBe(300);
    expect(draggedWidth('end', true, 280, -20)).toBe(300);
  });
});
