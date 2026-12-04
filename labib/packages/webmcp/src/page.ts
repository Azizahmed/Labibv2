/**
 * What runs inside a web page of a Labib browser window: the page's side of WebMCP.
 *
 * Electron 44 (Chromium 152) has WebMCP natively, behind the Blink feature `WebMCP` (off by default; Labib's web
 * windows turn it on with `webPreferences.enableBlinkFeatures`). It is the spec's current shape: `document.modelContext`
 * with `registerTool(tool, { signal })`, `getTools()`, `executeTool(tool, input)` and the `toolchange` event, and the
 * declarative tools of `<form toolname=…>`. Chromium 152's `getTools()` gives `inputSchema` as JSON text and its
 * `executeTool()` takes the input as JSON text, where the spec's IDL says objects; Electron 45 (Chromium 156) gives
 * and takes objects. Both are read here.
 *
 * `installWebMcp` runs in the page's main world before any of the page's scripts (the preload hands it to
 * `contextBridge.executeInMainWorld`, contextIsolation on: the page never reaches the preload or Node). It:
 *  1. gives the page a spec-shaped `document.modelContext` where the browser has none (an older or newer Electron);
 *  2. gives it the explainer's `navigator.modelContext` (`provideContext`, `clearContext`, `registerTool`,
 *     `unregisterTool`, `execute(input, client)` with `client.requestUserInteraction(cb)`), which pages and the MCP-B
 *     libraries written for Chrome's first preview use, on top of `document.modelContext`;
 *  3. reports the page's tools to Labib (`api.tools`) whenever they change, and runs a call Labib sends (`api.listen`)
 *     through `document.modelContext.executeTool`, so a native tool, a declarative one and a polyfilled one run the
 *     same way.
 * The only thing that leaves the page is the tools' list and what a tool answers: no cookie, storage or DOM.
 *
 * The function is serialized (Electron runs its text in the main world), so it must not use anything outside itself.
 */

/** What the preload hands the page's script (each function crosses the context bridge). */
export interface PageApi {
  /** the page's tools, as JSON text (an array of { name, title, description, inputSchema, annotations }) */
  tools(json: string): void;
  /** Labib's calls: `fn(callId, toolName, inputJson)` */
  listen(fn: (callId: string, name: string, inputJson: string) => void): void;
  /** the answer of a call: `ok` false carries the error's text */
  done(callId: string, ok: boolean, text: string): void;
  /** a tool asks for the user (`requestUserInteraction`): resolves once the window is in front */
  interact(): Promise<unknown>;
  /** the tool is done with the user */
  interactDone(): void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function installWebMcp(api: PageApi, g: any = globalThis): string {
  const doc = g.document;
  const nav = g.navigator;
  if (!doc || !nav) return 'no document';
  const Err = (name: string, message: string): Error => {
    try { return new g.DOMException(message, name); } catch { const e = new Error(message); e.name = name; return e; }
  };
  const NAME = /^[A-Za-z0-9_.-]{1,128}$/;
  const native = !!doc.modelContext;

  // 1. the spec's document.modelContext, where the browser has none
  if (!native) {
    const tools = new Map<string, any>();
    const target = new g.EventTarget();
    const changed = () => {
      const ev = new g.Event('toolchange');
      target.dispatchEvent(ev);
      try { if (typeof poly.ontoolchange === 'function') poly.ontoolchange.call(poly, ev); } catch { /* the page's handler */ }
    };
    const snapshot = (t: any) => Object.freeze({
      name: t.name, title: t.title ?? null, description: t.description, inputSchema: t.inputSchema ?? null,
      outputSchema: t.outputSchema ?? null, annotations: t.annotations ?? null, source: g, origin: g.location ? g.location.origin : null,
    });
    const poly: any = {
      ontoolchange: null,
      registerTool(tool: any, options: any = {}) {
        try {
          if (!tool || typeof tool !== 'object') throw new TypeError('registerTool needs a tool');
          const name = String(tool.name ?? '');
          if (!NAME.test(name)) throw Err('InvalidStateError', `"${name}" is not a tool name`);
          if (!tool.description || typeof tool.description !== 'string') throw Err('InvalidStateError', 'A tool needs a description');
          if (typeof tool.execute !== 'function') throw new TypeError('A tool needs an execute function');
          if (tools.has(name)) throw Err('InvalidStateError', `A tool named "${name}" is already registered`);
          const signal = options && options.signal;
          if (signal && signal.aborted) throw signal.reason ?? Err('AbortError', 'aborted');
          const entry = { ...tool, name, inputSchema: tool.inputSchema && typeof tool.inputSchema === 'object' ? JSON.parse(JSON.stringify(tool.inputSchema)) : undefined };
          tools.set(name, entry);
          if (signal) signal.addEventListener('abort', () => { if (tools.get(name) === entry) { tools.delete(name); changed(); } }, { once: true });
          changed();
          return Promise.resolve(undefined);
        } catch (e) {
          return Promise.reject(e);
        }
      },
      getTools() {
        return Promise.resolve([...tools.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map(snapshot));
      },
      async executeTool(tool: any, input?: any, options: any = {}) {
        const t = tools.get(String(tool && tool.name));
        if (!t) throw Err('NotFoundError', 'There is no such tool');
        let obj = input;
        if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch { throw Err('DataError', 'The input is not JSON'); } }
        const signal = (options && options.signal) || new g.AbortController().signal;
        const r = await t.execute(obj ?? {}, { signal });
        try { return JSON.stringify(r === undefined ? null : r); } catch { throw Err('OperationError', 'The tool\'s answer is not JSON'); }
      },
      addEventListener: (type: string, fn: any, o?: any) => target.addEventListener(type, fn, o),
      removeEventListener: (type: string, fn: any, o?: any) => target.removeEventListener(type, fn, o),
      dispatchEvent: (ev: any) => target.dispatchEvent(ev),
    };
    Object.defineProperty(doc, 'modelContext', { value: poly, configurable: true, enumerable: true });
  }
  const mc = doc.modelContext;

  // 2. the explainer's navigator.modelContext, on top of document.modelContext
  if (!nav.modelContext) {
    const mine = new Map<string, any>();
    const client = Object.freeze({
      requestUserInteraction: async (cb: any) => {
        if (typeof cb !== 'function') throw new TypeError('requestUserInteraction needs a function');
        await api.interact();
        try { return await cb(); } finally { api.interactDone(); }
      },
    });
    const add = (tool: any) => {
      if (!tool || typeof tool !== 'object') throw new TypeError('registerTool needs a tool');
      const name = String(tool.name ?? '');
      if (mine.has(name)) throw Err('InvalidStateError', `A tool named "${name}" is already registered`);
      if (typeof tool.execute !== 'function') throw new TypeError('A tool needs an execute function');
      const ac = new g.AbortController();
      mine.set(name, ac);
      const run = tool.execute;
      Promise.resolve(mc.registerTool({
        name, description: tool.description, ...(tool.title ? { title: tool.title } : {}),
        ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}), ...(tool.annotations ? { annotations: tool.annotations } : {}),
        execute: (input: any) => run.call(tool, input, client),
      }, { signal: ac.signal })).catch((e: any) => {
        if (mine.get(name) === ac) mine.delete(name);
        try { g.console.warn('navigator.modelContext.registerTool:', e && e.message ? e.message : e); } catch { /* no console */ }
      });
    };
    const remove = (name: string) => {
      const ac = mine.get(name);
      if (!ac) return false;
      mine.delete(name);
      ac.abort();
      return true;
    };
    const legacy = Object.freeze({
      provideContext(context: any = {}) {
        for (const n of [...mine.keys()]) remove(n);
        for (const t of (context && context.tools) || []) add(t);
      },
      clearContext() { for (const n of [...mine.keys()]) remove(n); },
      registerTool(tool: any) {
        add(tool);
        const name = String(tool.name);
        return Object.freeze({ unregister: () => { remove(name); } });
      },
      unregisterTool(name: string) {
        if (!remove(String(name))) throw Err('NotFoundError', `There is no tool named "${name}"`);
      },
    });
    Object.defineProperty(nav, 'modelContext', { value: legacy, configurable: true, enumerable: true });
  }

  // 3. Labib's side: the list, and the calls
  let seq = 0;
  let queued = false;
  const report = async () => {
    const my = ++seq;
    let list: any[];
    try { list = await mc.getTools(); } catch { return; }
    if (my !== seq) return;
    const out = [];
    for (const t of list || []) {
      let schema = t.inputSchema;
      if (typeof schema === 'string') { try { schema = JSON.parse(schema); } catch { schema = undefined; } }
      const a = t.annotations || {};
      out.push({
        name: String(t.name), description: String(t.description ?? ''), ...(t.title ? { title: String(t.title) } : {}),
        ...(schema && typeof schema === 'object' ? { inputSchema: schema } : {}),
        annotations: { readOnlyHint: a.readOnlyHint === true, untrustedContentHint: a.untrustedContentHint === true },
      });
    }
    let json = '[]';
    try { json = JSON.stringify(out); } catch { /* a schema that is not JSON */ }
    api.tools(json);
  };
  const refresh = () => {
    if (queued) return;
    queued = true;
    g.setTimeout(() => { queued = false; void report(); }, 0);
  };
  try { mc.addEventListener('toolchange', refresh); } catch { /* no events: the page's load still reports */ }
  // declarative tools (`<form toolname>`) come with the document's parsing
  doc.addEventListener('DOMContentLoaded', refresh);
  g.addEventListener('load', refresh);
  refresh();

  // How the browser's executeTool wants its input, once a call has shown it. Refusals of the input's shape, seen in
  // Electron: Chromium 152 «UnknownError: Failed to parse input arguments»; Chromium 156 «TypeError: Failed to execute
  // 'executeTool' on 'ModelContext': invalid input object: value is not an object». Both come before the tool runs; a
  // tool that ran and threw comes back as «UnknownError: Tool was executed but the invocation failed…» on 156, and as
  // the tool's own error on 152, neither of which matches.
  let shape: 'text' | 'object' | undefined;
  const refusedInput = (e: any): boolean => /failed to parse input|invalid input object/i.test(String(e && e.message));

  api.listen((callId: string, name: string, inputJson: string) => {
    void (async () => {
      try {
        const list = await mc.getTools();
        const t = (list || []).find((x: any) => x && x.name === name);
        if (!t) { api.done(callId, false, `NotFoundError: the page has no tool "${name}" now`); return; }
        // a declarative tool without `toolautosubmit` fills its form and waits for the user to send it: the window
        // comes forward for them, as for requestUserInteraction
        let form: any;
        try { form = typeof doc.querySelectorAll === 'function' ? [...doc.querySelectorAll('form[toolname]')].find((f: any) => f.getAttribute('toolname') === name) : undefined; } catch { form = undefined; }
        const byUser = !!form && !form.hasAttribute('toolautosubmit');
        if (byUser) await api.interact();
        let r: any;
        try {
          // Chromium 152 takes the input as JSON text; Chromium 156 (Electron 45) takes an object, as the spec's IDL
          // says. A call goes in the shape this page last took first; a browser that refuses that shape before running
          // anything gets the other one once (never after the tool ran: its own errors are not retried)
          const asObject = (): any => { const v = JSON.parse(inputJson); return v && typeof v === 'object' ? v : {}; };
          const first = shape === 'object' ? 'object' : 'text';
          try {
            r = await mc.executeTool(t, first === 'object' ? asObject() : inputJson);
            if (native) shape = first;
          } catch (e: any) {
            if (!native || !refusedInput(e)) throw e;
            const other = first === 'object' ? 'text' : 'object';
            r = await mc.executeTool(t, other === 'object' ? asObject() : inputJson);
            shape = other;
          }
        } finally {
          if (byUser) api.interactDone();
        }
        api.done(callId, true, typeof r === 'string' ? r : JSON.stringify(r === undefined ? null : r));
      } catch (e: any) {
        api.done(callId, false, `${e && e.name ? `${e.name}: ` : ''}${e && e.message ? e.message : String(e)}`);
      }
    })();
  });
  return native ? 'native' : 'polyfill';
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** IPC channels between the preload and the main process */
export const CHANNEL = 'labib-webmcp';
export const CALL_CHANNEL = 'labib-webmcp:call';
export const INTERACT_CHANNEL = 'labib-webmcp:interact';
/** the most of the tools' list the preload passes on */
export const MAX_REPORT_CHARS = 2_000_000;

/**
 * The preload of a Labib web window, as the text of a file (sandboxed: it requires only `electron`). It passes the
 * page's script a small API (`PageApi`) through `contextBridge.executeInMainWorld`, which nothing else of the page can
 * reach, and carries its messages on the window's own IPC channels.
 */
export function preloadSource(): string {
  return `'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const CH = ${JSON.stringify(CHANNEL)};
let listener = null;
ipcRenderer.on(${JSON.stringify(CALL_CHANNEL)}, (_e, id, name, input) => {
  if (listener) listener(String(id), String(name), String(input));
  else ipcRenderer.send(CH, 'done', String(id), false, 'The page is not ready yet');
});
const api = {
  tools: (json) => { const s = String(json); if (s.length <= ${MAX_REPORT_CHARS}) ipcRenderer.send(CH, 'tools', s); },
  listen: (fn) => { if (!listener && typeof fn === 'function') listener = fn; },
  done: (id, ok, text) => ipcRenderer.send(CH, 'done', String(id), ok === true, String(text).slice(0, ${MAX_REPORT_CHARS})),
  interact: () => ipcRenderer.invoke(${JSON.stringify(INTERACT_CHANNEL)}),
  interactDone: () => ipcRenderer.send(CH, 'interactDone'),
};
try {
  const how = contextBridge.executeInMainWorld({ func: ${installWebMcp.toString()}, args: [api] });
  ipcRenderer.send(CH, 'ready', String(how));
} catch (e) {
  ipcRenderer.send(CH, 'error', String(e && e.message || e));
}
`;
}
