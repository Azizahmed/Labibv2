/**
 * The new-agent page's helpers without a window: the agent builder's interview over a fake gateway, the health check of
 * a hired ready agent, its notice and the offer to connect apps, in English and Arabic.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { Methods, type MethodName, type Routine } from '@appubot/protocol';
import { readBuilt, skillChips, type GatewayCall } from '@labib/catalogue';
import { HealthCard, agentHealth, appConnected, routineState } from '../src/agentHealth';
import { bundledCatalogue } from '../src/catalogueData';
import type { HireBridge } from '../src/hireStore';
import { installTranslations } from '../src/i18n';
import { askBuilder, endBuilder, replyText, startBuilder, type AnyCall } from '../src/library/builder';
import { ConnectNeeds } from '../src/library/ConnectNeeds';
import { appLabel, appName, whenText } from '../src/library/words';
import { LIBRARY_AR, LIBRARY_EN } from '../src/library/strings';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

const arabic = async () => { setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); };

describe('the agent builder over the gateway', () => {
  /** a gateway that checks each call by the protocol, and answers the builder's turns from a script */
  function builderGateway(replies: { status: 'complete' | 'error' | 'streaming'; text: string; error?: string }[][]) {
    const calls: [string, Record<string, unknown>][] = [];
    let turn = -1;
    let poll = 0;
    const call = (async (method: MethodName, params: unknown) => {
      const p = Methods[method].params.parse(params) as Record<string, unknown>;
      calls.push([method, p]);
      switch (method) {
        case 'bots.create': return { id: 'bot-builder' };
        case 'chat.send': turn++; poll = 0; return { userMessage: { threadId: 'thr-1' }, agentMessageId: `msg-${turn}` };
        case 'threads.get': {
          const steps = replies[turn]!;
          const r = steps[Math.min(poll++, steps.length - 1)]!;
          return { thread: { id: 'thr-1' }, messages: [{ id: `msg-${turn}`, role: 'agent', status: r.status, error: r.error, parts: [{ type: 'text', text: r.text }] }] };
        }
        case 'bots.delete': return { ok: true };
        default: throw new Error(`unexpected ${method}`);
      }
    }) as unknown as AnyCall;
    return { call, calls };
  }
  const chips = () => skillChips(bundledCatalogue(), 'ar');

  it('is made on the person\'s engine, quiet and without the computer, told its job in the interface\'s language', async () => {
    const gw = builderGateway([]);
    const id = await startBuilder(gw.call, { providerId: 'codex', lang: 'ar', skills: chips(), name: 'باني الوكلاء', job: 'يكتب معك مسودة وكيل جديد' });
    expect(id).toBe('bot-builder');
    const [, p] = gw.calls[0]!;
    expect(p).toMatchObject({ name: 'باني الوكلاء', providerId: 'codex', greet: false, computerUse: false });
    expect(p['instructions']).toContain('Speak Arabic');
  });

  it('waits for the whole reply, then the draft in it fills the page', async () => {
    const draft = '```labib-agent\n{"name":"مها","role":"تتابع افتتاح المقاهي في الرياض","skills":["trend-scan"],"routines":[{"when":"daily 08:00","name":"صباحًا","what":"ابحثي عن مقاهٍ جديدة"}],"apps":["site:instagram.com"]}\n```';
    const gw = builderGateway([
      [{ status: 'streaming', text: 'لمن' }, { status: 'complete', text: 'لمن هذا الوكيل؟' }],
      [{ status: 'streaming', text: '' }, { status: 'streaming', text: 'هذه' }, { status: 'complete', text: `هذه المسودة.\n\n${draft}` }],
    ]);
    const first = await askBuilder(gw.call, 'bot-builder', 'أريد وكيلًا للمقاهي', { pollMs: 1 });
    expect(first).toBe('لمن هذا الوكيل؟');
    expect(readBuilt(first, chips().map((c) => c.id))).toBeUndefined();
    const second = await askBuilder(gw.call, 'bot-builder', 'لي أنا', { pollMs: 1 });
    expect(replyText(second)).toBe('هذه المسودة.');
    const built = readBuilt(second, chips().map((c) => c.id))!;
    expect(built.name).toBe('مها');
    expect(built.routines[0]!.when).toEqual({ kind: 'daily', time: '08:00' });
    expect(gw.calls.filter(([m]) => m === 'chat.send').map(([, p]) => p['text'])).toEqual(['أريد وكيلًا للمقاهي', 'لي أنا']);
  });

  it('says why when the turn fails or takes too long, and is deleted with its folder at the end', async () => {
    const failed = builderGateway([[{ status: 'error', text: '', error: 'the engine is signed out' }]]);
    await expect(askBuilder(failed.call, 'bot-builder', 'hi', { pollMs: 1 })).rejects.toThrow('the engine is signed out');
    const slow = builderGateway([[{ status: 'streaming', text: '' }]]);
    let clock = 0;
    await expect(askBuilder(slow.call, 'bot-builder', 'hi', { pollMs: 1, timeoutMs: 10, now: () => (clock += 5) })).rejects.toThrow('no answer in time');
    await endBuilder(slow.call, 'bot-builder');
    expect(slow.calls.at(-1)).toEqual(['bots.delete', { id: 'bot-builder', deleteWorkspace: true }]);
  });
});

describe('the health check', () => {
  const NOW = new Date('2026-12-07T10:00:00').getTime();
  const routine = (over: Partial<Routine>): Routine => ({
    id: 'rtn-1', botId: 'bot-1', name: 'Morning research', prompt: 'Look', schedule: '0 7 * * *', enabled: true, deliverTo: 'notify',
    createdAt: new Date('2026-12-01T00:00:00').getTime(), updatedAt: 0, ...over,
  });
  const bot = { id: 'bot-1', appsOff: [] as string[], template: { id: 'creator-invoice-chaser', apps: ['gmail', 'jadawel', 'site:x.com'] } };

  it('says nothing for an agent made from scratch, or while the apps are not known', () => {
    expect(agentHealth({ bot: { id: 'b', appsOff: [] }, routines: [routine({ lastRunAt: 0 })], threads: [], connections: [], connectors: [], now: NOW })).toEqual([]);
    expect(agentHealth({ bot, routines: [], threads: [], connections: null, connectors: null, now: NOW })).toEqual([]);
  });

  it('names each app it needs that is not connected, or turned off for it; a site is never judged', () => {
    const connections = [{ slug: 'gmail', connectedAccountId: 'ca1', status: 'ACTIVE' }];
    const problems = agentHealth({ bot, routines: [], threads: [], connections, connectors: [], now: NOW });
    expect(problems).toEqual([{ kind: 'app', app: 'jadawel' }]);
    // Jadawel added as a custom connector counts as connected; Gmail turned off for this agent does not
    const fixed = agentHealth({ bot: { ...bot, appsOff: ['gmail'] }, routines: [], threads: [], connections, connectors: [{ name: 'Jadawel', status: 'connected' }], now: NOW });
    expect(fixed).toEqual([{ kind: 'app', app: 'gmail' }]);
    expect(appConnected('gmail', [{ slug: 'gmail', connectedAccountId: 'x', status: 'EXPIRED' }])).toBe(false);
    expect(appConnected('paypal', [{ slug: 'paypal_direct', connectedAccountId: 'x', status: 'ACTIVE' }])).toBe(true);
  });

  it('knows a routine that missed its time, one that failed, and one that is fine', () => {
    // due at 07:00 this morning, it is 10:00 and its last run was yesterday
    expect(routineState(routine({ lastRunAt: new Date('2026-12-06T07:00:05').getTime() }), [], NOW)).toBe('missed');
    expect(routineState(routine({ lastRunAt: new Date('2026-12-07T07:00:05').getTime() }), [], NOW)).toBe('ok');
    // made after its last time: not due yet
    expect(routineState(routine({ createdAt: new Date('2026-12-07T08:00:00').getTime() }), [], NOW)).toBe('ok');
    // within the grace of its time: a busy chat may still be starting it
    expect(routineState(routine({ lastRunAt: 0 }), [], new Date('2026-12-07T07:10:00').getTime())).toBe('ok');
    expect(routineState(routine({ lastRunAt: new Date('2026-12-07T07:00:05').getTime(), lastThreadId: 'thr-1' }), [{ id: 'thr-1', status: 'error' }], NOW)).toBe('failed');
    expect(routineState(routine({ enabled: false, lastRunAt: 0 }), [], NOW)).toBe('ok');
    // a schedule of another shape is judged by when it was next due
    expect(routineState(routine({ schedule: '*/5 * * * *', nextRunAt: NOW - 60 * 60_000 }), [], NOW)).toBe('missed');
    const problems = agentHealth({ bot, routines: [routine({ lastRunAt: 0 }), routine({ id: 'rtn-2', botId: 'other', lastRunAt: 0 })], threads: [], connections: null, connectors: null, now: NOW });
    expect(problems.map((p) => p.kind)).toEqual(['routineMissed']);
  });

  it('tells the person in English and in Arabic, with the step that fixes each', async () => {
    const problems = [{ kind: 'app' as const, app: 'jadawel' }, { kind: 'routineFailed' as const, routine: routine({}) }, { kind: 'routineMissed' as const, routine: routine({ name: 'Monthly invoice check' }) }];
    const draw = () => renderToStaticMarkup(createElement(HealthCard, { name: 'Hessa', problems, onConnect: () => {}, onRun: () => {}, onHide: () => {} }));
    setLocale('en');
    const en = draw();
    expect(en).toContain('Hessa needs your attention');
    expect(en).toContain('Jadawel isn’t connected, so Hessa can’t use it.');
    expect(en).toContain('The routine “Morning research” failed on its last run.');
    expect(en).toContain('The routine “Monthly invoice check” didn’t run when it was due.');
    expect(en.match(/>Connect</g)).toHaveLength(1);
    expect(en.match(/>Run it now</g)).toHaveLength(2);
    await arabic();
    const ar = renderToStaticMarkup(createElement(HealthCard, { name: 'حصة', problems, onConnect: () => {}, onRun: () => {}, onHide: () => {} }));
    expect(ar).toContain('حصة يحتاج انتباهك');
    expect(ar).toContain('جداول غير مربوط، فلا يستطيع حصة استخدامه.');
    expect(ar).toContain('فشل الروتين «Morning research» في آخر تشغيل له.');
    expect(ar).toContain('>اربط<');
    expect(ar).toContain('>شغّله الآن<');
    setLocale('en');
  });
});

describe('the parts in words', () => {
  it('say a schedule and an app in English and Arabic', async () => {
    setLocale('en');
    expect(whenText({ kind: 'weekly', day: 'sun', time: '09:00' })).toBe('Every Sunday at 09:00');
    expect(whenText({ kind: 'workdays', time: '12:30' })).toBe('Sunday to Thursday at 12:30');
    expect(whenText({ kind: 'every', hours: 2 })).toBe('Every 2 hours');
    expect(whenText({ kind: 'every', hours: 1 })).toBe('Every hour');
    expect(appLabel('site:x.com')).toBe('X in your browser');
    expect(appName('googlecalendar')).toBe('Google Calendar');
    expect(appName('site:example.org')).toBe('example.org');
    expect(appName('hubspot')).toBe('Hubspot');
    await arabic();
    expect(whenText({ kind: 'weekly', day: 'sun', time: '09:00' })).toBe('كل يوم الأحد الساعة 09:00');
    expect(whenText({ kind: 'every', hours: 2 })).toBe('كل ساعتين');
    expect(whenText({ kind: 'request' })).toBe('عند الطلب');
    expect(appLabel('site:snapchat.com')).toBe('سناب شات في متصفحك');
    expect(appName('googlecalendar')).toBe('تقويم Google');
    setLocale('en');
  });

  it('names every app and site the ready agents need, in both languages', async () => {
    const c = bundledCatalogue();
    const apps = new Set([...c.starters.flatMap((s) => s.body.starter.agent.apps), ...c.teams.flatMap((t) => t.body.team.agents.flatMap((a) => a.apps))]);
    expect(apps.size).toBeGreaterThan(0);
    for (const table of [LIBRARY_EN, LIBRARY_AR]) {
      for (const a of apps) expect(table[a.startsWith('site:') ? `labib.app.site.${a.slice(5)}` : `labib.app.name.${a}`], a).toBeTruthy();
    }
    expect(appName('whatsapp')).toBe('WhatsApp');
    await arabic();
    expect(appName('googledocs')).toBe('مستندات Google');
    setLocale('en');
  });
});

describe('connecting what a hired agent needs', () => {
  const bridge: HireBridge = {
    call: (async () => new Promise(() => {})) as unknown as GatewayCall,
    providers: [], defaultProviderId: 'claude-code',
  };
  it('lists its apps with Connect, and its sites with a line on signing in, in both languages', async () => {
    setLocale('en');
    const en = renderToStaticMarkup(createElement(ConnectNeeds, { name: 'Hessa', apps: ['gmail', 'jadawel', 'site:x.com'], bridge, onDone: () => {} }));
    expect(en).toContain('Hessa is hired');
    expect(en.match(/>Connect</g)).toHaveLength(2);
    expect(en).toContain('Sign in on X in your browser once; the agent reads it there.');
    expect(en).toContain('>Done<');
    await arabic();
    const ar = renderToStaticMarkup(createElement(ConnectNeeds, { name: 'حصة', apps: ['gmail', 'site:x.com'], bridge, onDone: () => {} }));
    expect(ar).toContain('تم توظيف حصة');
    expect(ar).toContain('>اربط<');
    expect(ar).toContain('سجّل دخولك في إكس في متصفحك مرة واحدة');
    setLocale('en');
  });
});
