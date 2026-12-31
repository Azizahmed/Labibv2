/** Jadawel on the Apps page and an app's card in the chat, in both languages. */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { cardPart } from '@labib/genui';
import { installTranslations } from '../src/i18n';
import { ComponentCard } from '../src/genui/ComponentCard';
import type { Message } from '@appubot/protocol';
import { AppBuilding, JadawelPage, JadawelPanel, aboutApp, buildingOf, builtApps, jadawelState, type JadawelState } from '../src/jadawel';
import { ago } from '../src/jadawel/AppsHome';
import { appKind } from '../src/jadawel/appKind';
import { JADAWEL_AR, JADAWEL_EN } from '../src/jadawel/strings';

const h = createElement;
const none = () => {};
const Plain = ({ children }: { children: ReactNode }) => h('button', null, children);
const panel = (locale: 'en' | 'ar', state: JadawelState, workspace?: string) => {
  setLocale(locale);
  return renderToStaticMarkup(h(JadawelPanel, { Button: ({ children }: { children: ReactNode }) => h('button', null, children), state, workspace, onConnect: none, onDisconnect: none, onOpen: none, onRetry: none })).replace(/[⁦-⁩]/g, '');
};
const buttons = (html: string) => [...html.matchAll(/<button>(.*?)<\/button>/g)].map((m) => m[1]);

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.jadawel.name')).toBe('جداول'));
});

describe('Jadawel on the Apps page', () => {
  it('has the same words in both languages, plain ones in Arabic', () => {
    expect(Object.keys(JADAWEL_AR)).toEqual(Object.keys(JADAWEL_EN));
    expect(Object.values(JADAWEL_AR).join('')).not.toMatch(/[ً-ٍ٠-٩!—]/);
  });
  it('knows how it is doing', () => {
    expect(jadawelState(undefined, false)).toBe('none');
    expect(jadawelState({ status: 'EXPIRED' }, true)).toBe('connecting');
    expect(jadawelState({ status: 'EXPIRED' }, false)).toBe('ended');
    expect(jadawelState({ status: 'ACTIVE', unreachable: true, readOnly: true }, false)).toBe('away');
    expect(jadawelState({ status: 'ACTIVE', readOnly: true }, false)).toBe('reading');
    expect(jadawelState({ status: 'ACTIVE' }, false)).toBe('connected');
  });
  it('offers what fits each state', () => {
    expect(buttons(panel('en', 'none'))).toEqual(['Connect Jadawel']);
    expect(buttons(panel('ar', 'none'))).toEqual(['ربط جداول']);
    expect(buttons(panel('ar', 'connecting'))).toEqual(['فتح الصفحة مرة أخرى']);
    expect(buttons(panel('ar', 'connected'))).toEqual(['فتح جداول', 'فصل']);
    expect(buttons(panel('en', 'reading'))).toEqual(['Let agents make apps', 'Open Jadawel', 'Disconnect']);
    expect(buttons(panel('en', 'ended'))).toEqual(['Connect again', 'Disconnect']);
    expect(buttons(panel('en', 'away'))).toEqual(['Try again', 'Disconnect']);
  });
  it('names the workspace when Jadawel says it, and nothing in its place when not', () => {
    expect(panel('ar', 'connected', 'شركة النور')).toContain('مساحة العمل: شركة النور');
    expect(panel('ar', 'connected')).not.toContain('مساحة العمل');
  });
});

describe('the account at Jadawel, on its page', () => {
  const page = (locale: 'en' | 'ar', hasPassword?: boolean, state: JadawelState = 'connected') => {
    setLocale(locale);
    return renderToStaticMarkup(h(JadawelPage, { Button: Plain, state, workspace: 'لبيب', hasPassword, onConnect: none, onOpen: none, onRetry: none, onIdea: none }));
  };
  it('says how to sign in to one made for them, in both languages', () => {
    expect(page('ar', false)).toContain('أنشأنا لك حسابا جديدا في جداول');
    expect(page('en', false)).toContain('enter your email and the code we send to it');
  });
  it('says one they had was used, and nothing when it isn’t known or not connected', () => {
    expect(page('en', true)).toContain('the Jadawel account you already have');
    for (const quiet of [page('en'), page('en', false, 'none')]) expect(quiet).not.toContain('lb-jp-account');
  });
});

describe('all the apps, on its page', () => {
  const home = (locale: 'en' | 'ar', apps: { id: string; name: string; url: string; changedAt?: number }[], state: JadawelState = 'connected') => {
    setLocale(locale);
    return renderToStaticMarkup(h(JadawelPage, { Button: Plain, state, workspace: 'لبيب', apps, onApp: none, onConnect: none, onOpen: none, onRetry: none, onIdea: none }));
  };
  const apps = [{ id: '7', name: 'الفواتير', url: 'https://app.jadawl.site/page/7', changedAt: Date.now() - 3 * 3_600_000 }, { id: '8', name: 'Stock', url: 'https://app.jadawl.site/page/8' }];
  it('shows each by name with when it changed, and never its address', () => {
    const html = home('en', apps);
    expect([...html.matchAll(/<b><bdi>(.*?)<\/bdi>/g)].map((m) => m[1])).toEqual(['الفواتير', 'Stock']);
    expect(html).toContain('3 hours ago');
    expect(html).not.toContain('/page/');
    expect(home('ar', apps)).toContain(JADAWEL_AR['labib.jadawel.apps.title']);
  });
  it('is the page only once there is one and it is connected', () => {
    expect(home('en', [])).not.toContain('lb-ah-apps');
    expect(home('en', apps, 'ended')).not.toContain('lb-ah-apps');
  });
  it('leaves disconnecting to the Apps page', () => {
    for (const html of [home('en', apps), home('en', []), home('en', [], 'ended')]) expect(html).not.toContain('Disconnect');
    expect(buttons(panel('en', 'connected'))).toContain('Disconnect');
  });
  it('says when in both languages, without tanween', () => {
    const now = Date.now(), day = 86_400_000;
    setLocale('en');
    expect([0, day, 11 * day, 400 * day].map((d) => ago(now - d, now))).toEqual(['now', 'yesterday', '11 days ago', 'last year']);
    expect(ago(undefined)).toBe('');
    setLocale('ar');
    for (const d of [0, 1, 2, 5, 11, 40, 400]) expect(ago(now - d * day, now)).toMatch(/^[^\u064b-\u064d\u0660-\u0669]+$/);
  });
  it('knows an app by the first word that says it, then by its table', () => {
    expect(appKind('عملاء المتجر')).toBe('customers');
    expect(appKind('متابعة الفواتير')).toBe('invoices');
    expect(appKind('Clinic bookings')).toBe('bookings');
    expect(appKind('نور', 'المخزون')).toBe('stock');
    expect(appKind('نور')).toBe('other');
  });
});

describe('an app while it is built', () => {
  const tool = (slug: string, args: Record<string, unknown>, status = 'completed') => ({ type: 'tool_call', toolCallId: slug, title: 'appubot_apps_execute', kind: 'other', status, content: [], locations: [], rawInput: { tools: [{ tool_slug: slug, arguments: args }] } });
  const said = (...parts: unknown[]) => [{ id: 'm1', threadId: 't1', role: 'agent', parts, status: 'streaming', createdAt: 1, updatedAt: 1 } as unknown as Message];
  const table = tool('JADAWEL_DIRECT__create_table', { name: 'الفواتير', fields: [{ name: 'العميل' }, { name: 'المبلغ' }, { type: 'text' }] });
  const card = { type: 'component', id: 'c1', kind: 'app', status: 'ready', props: { name: 'فواتيري', url: 'https://app.jadawl.site/page/7' }, rev: 1, text: '' };

  it('is known by what the agent does in Jadawel', () => {
    expect(buildingOf(said({ type: 'text', text: 'حسنا' }))).toEqual({ step: 'plan', fields: [] });
    expect(buildingOf(said({ ...table, status: 'in_progress' }))).toEqual({ step: 'table', table: 'الفواتير', fields: ['العميل', 'المبلغ'] });
    expect(buildingOf(said({ ...table, status: 'failed' })).step).toBe('plan');
    const screens = [table, tool('JADAWEL_DIRECT__create_page_view', { name: 'فواتيري' }), tool('JADAWEL_DIRECT__update_page_view', { view_id: 7 }, 'in_progress')];
    expect(buildingOf(said(...screens))).toMatchObject({ step: 'screens', name: 'فواتيري' });
    expect(buildingOf(said(...screens, tool('jadawel_direct__update_page_view', { view_id: 7 }))).step).toBe('open');
    expect(buildingOf(said(tool('GMAIL_SEND', {}), { type: 'tool_call', toolCallId: 'x', title: 'x', status: 'completed', rawInput: 'odd' })).step).toBe('plan');
  });
  it('is there once its card is', () => {
    expect(builtApps(said(table))).toEqual([]);
    expect(builtApps(said(table, card))).toEqual([{ cardId: 'c1', name: 'فواتيري', url: 'https://app.jadawl.site/page/7' }]);
  });
  it('has its own part of the agent’s one chat', () => {
    const m = (id: string, role: 'user' | 'agent', ...parts: unknown[]) => ({ id, role, parts }) as unknown as Message;
    const chat = [m('a0', 'agent'), m('u1', 'user'), m('a1', 'agent'), m('u2', 'user'), m('a2', 'agent', card), m('a3', 'agent'), m('u4', 'user'), m('a4', 'agent')];
    const ids = (...a: Parameters<typeof aboutApp>) => aboutApp(...a).map((x) => x.id);
    expect(ids(chat, new Set())).toEqual([]);
    expect(ids(chat, new Set(['u4']))).toEqual(['u4', 'a4']);
    expect(ids(chat, new Set(['u4']), 'https://app.jadawl.site/page/7')).toEqual(['u2', 'a2', 'a3', 'u4', 'a4']);
  });
  it('shows its name, its fields and the step, in both languages', () => {
    const draw = (locale: 'en' | 'ar', state: 'working' | 'waiting' | 'ready') => { setLocale(locale); return renderToStaticMarkup(h(AppBuilding, { at: buildingOf(said(table)), state, agent: 'ليلى', Button: Plain, onOpen: none })); };
    const html = draw('ar', 'working');
    for (const x of ['الفواتير', 'العميل', 'المبلغ', 'ليلى', JADAWEL_AR['labib.jadawel.build.working'], 'aria-current="step"']) expect(html).toContain(x);
    expect(draw('en', 'waiting')).toContain('Answer it in the chat');
    expect(buttons(draw('en', 'working'))).toEqual([]);
    expect(buttons(draw('en', 'ready'))).toEqual(['Open the app']);
  });
});

describe('an app’s card', () => {
  const card = (locale: 'en' | 'ar', approval?: boolean) => {
    setLocale(locale);
    const part = cardPart({ id: 'cmp_1', kind: 'app', status: 'ready', rev: 1, props: { name: 'الفواتير والعملاء', url: 'https://app.jadawl.site/page/7', ...(approval ? { approval } : {}) } }, locale);
    return renderToStaticMarkup(h(ComponentCard, { part, onEvent: async () => {}, onOpenUrl: none, markdown: (x: string) => x }));
  };
  it('shows the name and an Open button, never the address', () => {
    const ar = card('ar');
    expect(ar).toContain('الفواتير والعملاء');
    expect(ar).toMatch(/>فتح<\/button>/);
    expect(ar).not.toContain('/page/7');
    expect(ar).not.toContain('ووافق عليه');
  });
  it('reads in the window’s direction, whatever the name’s letters', () => {
    expect(card('en')).toMatch(/<section[^>]* dir="ltr"/);
    expect(card('ar')).toMatch(/<section[^>]* dir="rtl"/);
  });
  it('says when Jadawel waits for an approval, in both languages', () => {
    expect(card('ar', true)).toContain('افتحه ووافق عليه مرة واحدة في جداول');
    expect(card('en', true)).toContain('approve it once in Jadawel');
  });
});
