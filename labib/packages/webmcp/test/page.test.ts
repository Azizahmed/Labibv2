/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { preloadSource, type PageApi } from '../src/page';
import { readTools } from '../src/registry';
import { fakeWindow, runPageScript, tick } from './fakePage';

function harness(o: { native?: boolean } = {}) {
  const win = fakeWindow(o);
  const reports: string[] = [];
  const answers = new Map<string, { ok: boolean; text: string }>();
  let listener: ((id: string, name: string, input: string) => void) | undefined;
  const events: string[] = [];
  const api: PageApi = {
    tools: (json) => { reports.push(json); },
    listen: (fn) => { listener = fn; },
    done: (id, ok, text) => { answers.set(id, { ok, text }); },
    interact: async () => { events.push('interact'); },
    interactDone: () => { events.push('interactDone'); },
  };
  const how = runPageScript(api, win);
  const tools = () => readTools(reports.at(-1) ?? '[]');
  const call = async (name: string, input: unknown, id = String(Math.random())) => {
    listener!(id, name, JSON.stringify(input));
    for (let i = 0; i < 50 && !answers.has(id); i++) await tick(2);
    return answers.get(id);
  };
  return { win, how, reports, tools, call, events };
}

describe('the page script, where the browser has no WebMCP (polyfill)', () => {
  it('gives the page the spec\'s document.modelContext and reports what it registers', async () => {
    const h = harness();
    expect(h.how).toBe('polyfill');
    const mc = h.win.document.modelContext;
    let changes = 0;
    mc.ontoolchange = () => { changes += 1; };
    const ac = new AbortController();
    await mc.registerTool({ name: 'add', description: 'Add', inputSchema: { type: 'object', properties: { a: { type: 'number' } } }, annotations: { readOnlyHint: true }, execute: ({ a, b }: any) => ({ sum: a + b }) }, { signal: ac.signal });
    await expect(mc.registerTool({ name: 'add', description: 'again', execute: () => 1 })).rejects.toMatchObject({ name: 'InvalidStateError' });
    await expect(mc.registerTool({ name: 'bad name', description: 'x', execute: () => 1 })).rejects.toMatchObject({ name: 'InvalidStateError' });
    await expect(mc.registerTool({ name: 'nodesc', execute: () => 1 })).rejects.toMatchObject({ name: 'InvalidStateError' });
    await tick(5);
    expect(h.tools()).toEqual([{ name: 'add', description: 'Add', inputSchema: { type: 'object', properties: { a: { type: 'number' } } }, annotations: { readOnlyHint: true } }]);
    expect(changes).toBe(1);
    expect(await h.call('add', { a: 2, b: 3 })).toEqual({ ok: true, text: '{"sum":5}' });
    ac.abort();
    await tick(5);
    expect(h.tools()).toEqual([]);
    expect(await h.call('add', { a: 1, b: 1 })).toMatchObject({ ok: false, text: expect.stringContaining('NotFoundError') });
  });

  it('gives the explainer\'s navigator.modelContext: provideContext, registerTool, unregisterTool, clearContext', async () => {
    const h = harness();
    const nmc = h.win.navigator.modelContext;
    nmc.provideContext({ tools: [
      { name: 'one', description: 'First', execute: () => 'a' },
      { name: 'two', description: 'Second', execute: () => ({ content: [{ type: 'text', text: 'b' }] }) },
    ] });
    await tick(5);
    expect(h.tools().map((t) => t.name)).toEqual(['one', 'two']);
    const reg = nmc.registerTool({ name: 'three', description: 'Third', execute: (input: any) => input.x * 2 });
    expect(() => nmc.registerTool({ name: 'three', description: 'again', execute: () => 0 })).toThrow(/already registered/);
    await tick(5);
    expect(await h.call('three', { x: 21 })).toEqual({ ok: true, text: '42' });
    reg.unregister();
    nmc.unregisterTool('one');
    expect(() => nmc.unregisterTool('nope')).toThrow(/no tool named/);
    await tick(5);
    expect(h.tools().map((t) => t.name)).toEqual(['two']);
    // provideContext replaces what it gave before
    nmc.provideContext({ tools: [{ name: 'four', description: 'Fourth', execute: () => 4 }] });
    await tick(5);
    expect(h.tools().map((t) => t.name)).toEqual(['four']);
    nmc.clearContext();
    await tick(5);
    expect(h.tools()).toEqual([]);
  });

  it('client.requestUserInteraction brings the window forward, runs the page\'s callback and returns its answer', async () => {
    const h = harness();
    h.win.navigator.modelContext.registerTool({
      name: 'buy', description: 'Buy it',
      execute: async (input: any, client: any) => {
        const ok = await client.requestUserInteraction(async () => { h.events.push('page asks the user'); return true; });
        return ok ? { bought: input.item } : { bought: null };
      },
    });
    await tick(5);
    expect(await h.call('buy', { item: 'book' })).toEqual({ ok: true, text: '{"bought":"book"}' });
    expect(h.events).toEqual(['interact', 'page asks the user', 'interactDone']);
  });

  it('a tool that throws comes back as an error, with its name', async () => {
    const h = harness();
    h.win.navigator.modelContext.registerTool({ name: 'fail', description: 'Fails', execute: () => { throw new RangeError('out of stock'); } });
    await tick(5);
    expect(await h.call('fail', {})).toEqual({ ok: false, text: 'RangeError: out of stock' });
  });
});

describe('the page script, on Chromium\'s own WebMCP (Electron 44, flag on)', () => {
  it('leaves document.modelContext the browser\'s, reads its JSON-text schemas, and calls with JSON text', async () => {
    const h = harness({ native: true });
    expect(h.how).toBe('native');
    const mc = h.win.document.modelContext;
    await mc.registerTool({ name: 'add', description: 'Add', inputSchema: { type: 'object', properties: { a: { type: 'number' } } }, execute: ({ a, b }: any) => ({ sum: a + b }) });
    await tick(5);
    expect(h.tools()).toEqual([{ name: 'add', description: 'Add', inputSchema: { type: 'object', properties: { a: { type: 'number' } } } }]);
    expect(await h.call('add', { a: 2, b: 3 })).toEqual({ ok: true, text: '{"sum":5}' });
    expect(mc.calls).toEqual(['{"a":2,"b":3}']);
  });

  it('puts the explainer\'s tools into the browser\'s registry, so one list holds both', async () => {
    const h = harness({ native: true });
    h.win.navigator.modelContext.registerTool({ name: 'legacy', description: 'Old style', execute: (i: any, client: any) => ({ got: i.v, hasClient: typeof client.requestUserInteraction }) });
    await h.win.document.modelContext.registerTool({ name: 'modern', description: 'New style', execute: () => 1 });
    await tick(5);
    expect(h.tools().map((t) => t.name).sort()).toEqual(['legacy', 'modern']);
    expect(await h.call('legacy', { v: 7 })).toEqual({ ok: true, text: '{"got":7,"hasClient":"function"}' });
    h.win.navigator.modelContext.unregisterTool('legacy');
    await tick(5);
    expect(h.tools().map((t) => t.name)).toEqual(['modern']);
  });

  it('retries with an object only when the browser refused the text before running anything', async () => {
    const win = fakeWindow({ native: true });
    const mc = win.document.modelContext;
    const seen: unknown[] = [];
    // a browser that follows the spec's IDL: an object, and refuses text before running
    mc.executeTool = async (t: any, input: unknown) => {
      seen.push(input);
      if (typeof input === 'string') throw new DOMException('Failed to parse input arguments', 'UnknownError');
      return JSON.stringify({ name: t.name, input });
    };
    const answers: Record<string, unknown> = {};
    let fn: any;
    runPageScript({ tools: () => undefined, listen: (f) => { fn = f; }, done: (id, ok, text) => { answers[id] = { ok, text }; }, interact: async () => undefined, interactDone: () => undefined }, win);
    await mc.registerTool({ name: 'x', description: 'x', execute: () => 1 });
    fn('c1', 'x', '{"a":1}');
    await tick(10);
    expect(answers.c1).toEqual({ ok: true, text: '{"name":"x","input":{"a":1}}' });
    expect(seen).toEqual(['{"a":1}', { a: 1 }]);
    // a tool's own TypeError is never a reason to run it twice
    mc.executeTool = async () => { seen.push('ran'); throw new TypeError('bad thing'); };
    fn('c2', 'x', '{}');
    await tick(10);
    expect(answers.c2).toEqual({ ok: false, text: 'TypeError: bad thing' });
    expect(seen.filter((s) => s === 'ran')).toHaveLength(1);
  });
});

describe('the page script, on Electron 45\'s WebMCP (Chromium 156)', () => {
  // As probed in Electron 45.6.0 (Chrome/156.0.8078.114): `executeTool` takes an object and refuses JSON text with a
  // TypeError before running anything; a tool that ran and threw comes back as an UnknownError; schemas are objects.
  function chromium156(win: any) {
    const mc = win.document.modelContext;
    const tools = new Map<string, any>();
    const seen: unknown[] = [];
    let runs = 0;
    mc.registerTool = async (tool: any) => { tools.set(tool.name, tool); };
    mc.getTools = async () => [...tools.values()].map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
    mc.executeTool = async (t: any, input: unknown) => {
      seen.push(input);
      if (input === null || typeof input !== 'object') {
        throw new TypeError("Failed to execute 'executeTool' on 'ModelContext': invalid input object: value is not an object");
      }
      runs++;
      try { return JSON.stringify(await tools.get(t.name).execute(input)); } catch {
        throw new DOMException('Tool was executed but the invocation failed. For example, the script function threw an error', 'UnknownError');
      }
    };
    return { mc, seen, runs: () => runs };
  }

  it('runs a page tool with an object after the text is refused, and sends objects from then on', async () => {
    const win = fakeWindow({ native: true });
    const b = chromium156(win);
    const answers: Record<string, unknown> = {};
    let fn: any;
    runPageScript({ tools: () => undefined, listen: (f) => { fn = f; }, done: (id, ok, text) => { answers[id] = { ok, text }; }, interact: async () => undefined, interactDone: () => undefined }, win);
    await b.mc.registerTool({ name: 'send_message', description: 'Send', inputSchema: { type: 'object' }, execute: (i: any) => ({ sent: i.text }) });
    fn('c1', 'send_message', '{"text":"hi"}');
    await tick(10);
    expect(answers.c1).toEqual({ ok: true, text: '{"sent":"hi"}' });
    expect(b.seen).toEqual(['{"text":"hi"}', { text: 'hi' }]);
    fn('c2', 'send_message', '{"text":"again"}');
    await tick(10);
    expect(answers.c2).toEqual({ ok: true, text: '{"sent":"again"}' });
    expect(b.seen.slice(2)).toEqual([{ text: 'again' }]);
    expect(b.runs()).toBe(2);
  });

  it('never runs a tool twice when it ran and threw', async () => {
    const win = fakeWindow({ native: true });
    const b = chromium156(win);
    const answers: Record<string, unknown> = {};
    let fn: any;
    runPageScript({ tools: () => undefined, listen: (f) => { fn = f; }, done: (id, ok, text) => { answers[id] = { ok, text }; }, interact: async () => undefined, interactDone: () => undefined }, win);
    await b.mc.registerTool({ name: 'pay', description: 'Pay', execute: () => { throw new RangeError('declined'); } });
    fn('c1', 'pay', '{}');
    await tick(10);
    expect(answers.c1).toEqual({ ok: false, text: 'UnknownError: Tool was executed but the invocation failed. For example, the script function threw an error' });
    expect(b.runs()).toBe(1);
    // the page now takes objects: the next call goes straight in as one, and still runs only once
    fn('c2', 'pay', '{}');
    await tick(10);
    expect(b.runs()).toBe(2);
    expect(b.seen.slice(-1)).toEqual([{}]);
  });
});

describe('the preload', () => {
  it('is a sandboxed preload\'s text: it requires only electron and hands the page script to executeInMainWorld', () => {
    const src = preloadSource();
    expect(src.match(/require\('([^']+)'\)/g)).toEqual(["require('electron')"]);
    expect(src).toContain('contextBridge.executeInMainWorld({ func: function installWebMcp');
    // it parses as a script
    expect(() => new Function('require', src)).not.toThrow();
  });

  it('passes the page only its channels, and only its first listener', () => {
    const sent: unknown[][] = [];
    let ran: any;
    const onCall: Record<string, (...a: unknown[]) => void> = {};
    const electron = {
      ipcRenderer: { send: (...a: unknown[]) => sent.push(a), on: (ch: string, fn: any) => { onCall[ch] = fn; }, invoke: async (ch: string) => ch },
      contextBridge: { executeInMainWorld: ({ func, args }: any) => { ran = { func, api: args[0] }; return 'native'; } },
    };
    new Function('require', preloadSource())((m: string) => (m === 'electron' ? electron : undefined));
    expect(sent).toEqual([['labib-webmcp', 'ready', 'native']]);
    expect(typeof ran.func).toBe('function');
    const api = ran.api as PageApi;
    const got: string[] = [];
    api.listen((id) => got.push(`first ${id}`));
    api.listen((id) => got.push(`second ${id}`));
    onCall['labib-webmcp:call']!({}, 'c1', 'tool', '{}');
    expect(got).toEqual(['first c1']);
    api.tools('[]');
    api.done('c1', true, 'ok');
    expect(sent.slice(1)).toEqual([['labib-webmcp', 'tools', '[]'], ['labib-webmcp', 'done', 'c1', true, 'ok']]);
  });
});
