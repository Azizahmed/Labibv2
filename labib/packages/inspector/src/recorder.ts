/**
 * The Inspector's memory: a bounded ring of entries per chat (`Ring`), fed by the core's hooks (the ACP tap, the
 * gateway's agent calls, the session's life) and read by the window (`read`, which can wait for the next entry).
 *
 * Off, every hook returns at its first line: nothing is copied, kept or matched. On, each message is copied once through
 * the redactor (nothing secret is ever kept) and cut to size; a run of message or thought chunks grows one entry
 * instead of adding one per chunk; a request's answer gets its time (a prompt's answer is the turn's).
 */
import type { InspectorEvent } from '@appubot/protocol';
import { classify, isRequest, isResponse, oneLine, type JsonRpc, type Kind } from './classify';
import { makeRedactor, type RedactLimits, type Redactor } from './redact';
import { Ring } from './ring';

export interface RecorderOptions {
  /** entries kept per chat (default 1500) */
  perThread?: number;
  /** bytes kept per chat, roughly (default 2 MB) */
  threadBytes?: number;
  /** chats kept (default 24): the one written to longest ago goes first */
  maxThreads?: number;
  /** the secrets the computer knows (its tokens, the agents' keys, the Vault's), read again at most every `secretsTtlMs` */
  secrets?: () => Iterable<string | undefined | null>;
  secretsTtlMs?: number;
  limits?: Partial<RedactLimits>;
  /** how long a waiting read waits for more after the first new entry, so a burst comes as one answer (default 40 ms) */
  batchMs?: number;
  now?: () => number;
}

export interface ReadParams { threadId?: string; after: number; waitMs: number; limit: number }
export interface ReadResult { enabled: boolean; seq: number; events: InspectorEvent[]; more: boolean }
export interface Status { enabled: boolean; events: number; threads: number }

type Dir = 'send' | 'recv';
interface Pending { method: string; ts: number }
interface Waiter { threadId?: string; done: () => void; timer: ReturnType<typeof setTimeout> }
/** what a growing chunk entry needs to grow: its session update's kind, its session, the text so far */
interface Growing { update: string; sessionId: string; text: string; capped: boolean }

const MERGED_TEXT_MAX = 20_000;
const PENDING_MAX = 1000;
const WAITERS_MAX = 16;
const THREAD_SECRETS_MAX = 6;
/** how much of a growing text is cleaned again with each chunk (longer than any secret it looks for) */
const REDACT_TAIL = 2048;

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});

export class Recorder {
  enabled = false;
  private seq = 0;
  private nextId = 1;
  private rings = new Map<string, { ring: Ring<InspectorEvent>; at: number }>();
  private bots = new Map<string, string>();
  private threadSecrets = new Map<string, string[]>();
  private pending = new Map<string, Pending>();
  private growing = new WeakMap<InspectorEvent, Growing>();
  private waiters: Waiter[] = [];
  private touched = new Set<string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private redactor: Redactor | null = null;
  private redactorAt = 0;
  private gatewayIds = 0;
  private readonly o: Required<Omit<RecorderOptions, 'secrets' | 'limits'>> & Pick<RecorderOptions, 'secrets' | 'limits'>;

  constructor(o: RecorderOptions = {}) {
    this.o = {
      perThread: o.perThread ?? 1500,
      threadBytes: o.threadBytes ?? 2_000_000,
      maxThreads: o.maxThreads ?? 24,
      secretsTtlMs: o.secretsTtlMs ?? 30_000,
      batchMs: o.batchMs ?? 40,
      now: o.now ?? Date.now,
      ...(o.secrets ? { secrets: o.secrets } : {}),
      ...(o.limits ? { limits: o.limits } : {}),
    };
  }

  /* ------------------------------------------------------------ switching */

  /** On or off. Off forgets everything it kept, and a waiting read is answered at once. */
  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) this.clear();
    this.wakeAll();
  }

  /** Forgets a chat's entries, or every chat's. */
  clear(threadId?: string): void {
    if (threadId) {
      this.rings.delete(threadId);
      for (const k of this.pending.keys()) if (k.startsWith(`${threadId}|`)) this.pending.delete(k);
    } else {
      this.rings.clear();
      this.pending.clear();
    }
    this.wakeAll();
  }

  status(): Status {
    let events = 0;
    for (const { ring } of this.rings.values()) events += ring.length;
    return { enabled: this.enabled, events, threads: this.rings.size };
  }

  /** A chat's bot (for entries that don't say it) and a secret of its session (its agent token): never kept in clear. */
  noteSession(threadId: string, botId: string, secret?: string): void {
    this.bots.set(threadId, botId);
    if (!secret) return;
    const list = (this.threadSecrets.get(threadId) ?? []).filter((s) => s !== secret);
    list.push(secret);
    this.threadSecrets.set(threadId, list.slice(-THREAD_SECRETS_MAX));
    this.redactor = null;
  }

  /* ------------------------------------------------------------ the hooks */

  /** One ACP message of a chat's session (`send`: to the agent). */
  acp(threadId: string, dir: Dir, msg: unknown): void {
    if (!this.enabled) return;
    const m = obj(msg) as JsonRpc;
    const ts = this.o.now();
    let requestMethod: string | undefined;
    let durationMs: number | undefined;
    if (isRequest(m)) {
      this.remember(`${threadId}|${dir}|${String(m.id)}`, { method: m.method!, ts });
    } else if (isResponse(m)) {
      // an answer goes the other way from its request
      const key = `${threadId}|${dir === 'send' ? 'recv' : 'send'}|${String(m.id)}`;
      const req = this.pending.get(key);
      if (req) { this.pending.delete(key); requestMethod = req.method; durationMs = ts - req.ts; }
    }
    const c = classify(dir, m, requestMethod);
    const r = this.redact();
    if (c.chunk !== undefined && dir === 'recv' && this.grow(threadId, m, c.update!, c.chunk, r)) return;
    const { data, size } = r.value(msg);
    const e = this.entry(threadId, {
      source: 'acp', dir, kind: c.kind, label: r.text(oneLine(c.label)), ts,
      ...(m.method ? { method: m.method } : requestMethod ? { method: requestMethod } : {}),
      ...(m.id !== undefined && m.id !== null ? { rpcId: m.id } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(c.error ? { error: r.text(c.error) } : {}),
      data,
    });
    if (c.chunk !== undefined && c.update) {
      e.count = 1;
      this.growing.set(e, { update: c.update, sessionId: String(obj(m.params).sessionId ?? ''), text: r.text(c.chunk), capped: false });
    }
    this.put(threadId, e, size);
  }

  /** A bot's gateway call: its params now, its answer (or error) and time when the returned function is called. */
  gateway(threadId: string, botId: string | undefined, method: string, params: unknown): ((result: unknown, error?: { code: string; message: string }) => void) | undefined {
    if (!this.enabled) return undefined;
    if (botId) this.bots.set(threadId, botId);
    const id = `g${++this.gatewayIds}`;
    const start = this.o.now();
    const r = this.redact();
    const p = r.value(params);
    this.put(threadId, this.entry(threadId, { source: 'gateway', dir: 'send', kind: 'gateway', method, rpcId: id, label: r.text(oneLine(`${method} ${brief(p.data)}`)), ts: start, data: p.data }), p.size);
    return (result, error) => {
      if (!this.enabled) return;
      const r2 = this.redact();
      const ts = this.o.now();
      const out = r2.value(error ?? result);
      this.put(threadId, this.entry(threadId, {
        source: 'gateway', dir: 'recv', kind: error ? 'error' : 'gateway', method, rpcId: id, ts, durationMs: ts - start,
        label: r2.text(oneLine(error ? `${method}: ${error.message} (${error.code})` : `${method} ✓ ${brief(out.data)}`)),
        ...(error ? { error: r2.text(error.message) } : {}),
        data: out.data,
      }), out.size);
    };
  }

  /** A moment of a chat's session: `started`, `restart`, `idle`, `closed`, `error`. */
  life(threadId: string, what: string, data: Record<string, unknown> = {}): void {
    if (!this.enabled) return;
    const r = this.redact();
    const d = r.value(data);
    const label = lifeLabel(what, d.data as Record<string, unknown>);
    this.put(threadId, this.entry(threadId, { source: 'life', kind: what === 'error' ? 'error' : 'life', method: what, label: r.text(oneLine(label)), ts: this.o.now(), ...(what === 'error' && typeof data.error === 'string' ? { error: r.text(data.error) } : {}), data: d.data }), d.size);
  }

  /* ------------------------------------------------------------ reading */

  /** The entries after `after`, of one chat or all; with `waitMs`, waits up to that long for one to come. */
  read(p: ReadParams): Promise<ReadResult> {
    const now = this.collect(p);
    if (now.events.length || p.waitMs <= 0 || !this.enabled) return Promise.resolve(now);
    return new Promise((resolve) => {
      const w: Waiter = {
        ...(p.threadId ? { threadId: p.threadId } : {}),
        done: () => { clearTimeout(w.timer); this.waiters = this.waiters.filter((x) => x !== w); resolve(this.collect(p)); },
        timer: setTimeout(() => w.done(), p.waitMs),
      };
      w.timer.unref?.();
      this.waiters.push(w);
      // a window that keeps asking without waiting for its answers can't pile them up
      while (this.waiters.length > WAITERS_MAX) this.waiters[0]!.done();
    });
  }

  private collect(p: ReadParams): ReadResult {
    const isOld = (e: InspectorEvent): boolean => e.seq <= p.after;
    let list: InspectorEvent[];
    if (p.threadId) list = this.rings.get(p.threadId)?.ring.after(isOld) ?? [];
    else list = [...this.rings.values()].flatMap(({ ring }) => ring.after(isOld)).sort((a, b) => a.seq - b.seq);
    const more = list.length > p.limit;
    if (more) list = list.slice(0, p.limit);
    return { enabled: this.enabled, seq: more ? list[list.length - 1]!.seq : this.seq, events: list, more };
  }

  /* ------------------------------------------------------------ inside */

  private redact(): Redactor {
    const now = this.o.now();
    if (!this.redactor || now - this.redactorAt > this.o.secretsTtlMs) {
      const known: (string | undefined | null)[] = [];
      try { if (this.o.secrets) known.push(...this.o.secrets()); } catch { /* the known secrets are a second net: the others still hold */ }
      for (const list of this.threadSecrets.values()) known.push(...list);
      this.redactor = makeRedactor(known, this.o.limits);
      this.redactorAt = now;
    }
    return this.redactor;
  }

  private remember(key: string, p: Pending): void {
    this.pending.set(key, p);
    if (this.pending.size > PENDING_MAX) this.pending.delete(this.pending.keys().next().value!);
  }

  private entry(threadId: string, e: Omit<InspectorEvent, 'id' | 'seq' | 'threadId'> & { kind: Kind }): InspectorEvent {
    const botId = this.bots.get(threadId);
    return { id: this.nextId++, seq: ++this.seq, threadId, ...(botId ? { botId } : {}), ...e };
  }

  private ringOf(threadId: string): Ring<InspectorEvent> {
    let r = this.rings.get(threadId);
    if (!r) {
      if (this.rings.size >= this.o.maxThreads) {
        let oldest: string | undefined;
        let at = Number.POSITIVE_INFINITY;
        for (const [k, v] of this.rings) if (v.at < at) { at = v.at; oldest = k; }
        if (oldest !== undefined) this.rings.delete(oldest);
      }
      r = { ring: new Ring<InspectorEvent>(this.o.perThread, this.o.threadBytes), at: 0 };
      this.rings.set(threadId, r);
    }
    r.at = this.seq;
    return r.ring;
  }

  private put(threadId: string, e: InspectorEvent, size: number): void {
    this.ringOf(threadId).push(e, size + e.label.length + 120);
    this.touch(threadId);
  }

  /** A chunk that continues the chat's newest entry (the same kind of chunk of the same session) grows it. */
  private grow(threadId: string, m: JsonRpc, update: string, chunk: string, r: Redactor): boolean {
    const ring = this.rings.get(threadId)?.ring;
    const last = ring?.last();
    const g = last && this.growing.get(last);
    if (!ring || !last || !g || g.update !== update || g.sessionId !== String(obj(m.params).sessionId ?? '')) return false;
    const next: Growing = { ...g };
    if (!g.capped) {
      // the end of the text so far is cleaned again with the new chunk: a secret split across chunks is caught whole
      const keep = Math.max(0, g.text.length - REDACT_TAIL);
      next.text = g.text.slice(0, keep) + r.text(g.text.slice(keep) + chunk);
      if (next.text.length > MERGED_TEXT_MAX) { next.text = `${next.text.slice(0, MERGED_TEXT_MAX)}…`; next.capped = true; }
    }
    // the entry keeps the first chunk's message, its text the whole run's
    const data = structuredClone(last.data) as { params?: { update?: { content?: { text?: string } } } };
    if (data?.params?.update?.content) data.params.update.content.text = next.text;
    const grown: InspectorEvent = { ...last, seq: ++this.seq, ts: this.o.now(), count: (last.count ?? 1) + 1, label: oneLine(update === 'user_message_chunk' ? `user: ${next.text}` : next.text), data };
    this.growing.set(grown, next);
    ring.replaceLast(grown, next.text.length + 400);
    this.touch(threadId);
    return true;
  }

  private touch(threadId: string): void {
    if (!this.waiters.length) return;
    this.touched.add(threadId);
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      const touched = this.touched;
      this.touched = new Set();
      for (const w of [...this.waiters]) if (!w.threadId || touched.has(w.threadId)) w.done();
    }, this.o.batchMs);
    this.flushTimer.unref?.();
  }

  private wakeAll(): void {
    for (const w of [...this.waiters]) w.done();
  }
}

/** a value in a few words, for a label */
function brief(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'object') return String(v);
  try { return JSON.stringify(v).slice(0, 160); } catch { return ''; }
}

function lifeLabel(what: string, d: Record<string, unknown>): string {
  const s = (k: string): string => (typeof d[k] === 'string' || typeof d[k] === 'number' ? String(d[k]) : '');
  switch (what) {
    case 'started': {
      const servers = Array.isArray(d.mcpServers) ? d.mcpServers.map((x) => String(obj(x).name ?? '')).filter(Boolean) : [];
      return [`session ${d.resumed ? 'resumed' : 'started'}`, s('providerId'), s('modelId') && `model ${s('modelId')}`, s('modeId') && `mode ${s('modeId')}`, s('pid') && `pid ${s('pid')}`, servers.length ? `MCP: ${servers.join(', ')}` : ''].filter(Boolean).join(' · ');
    }
    case 'restart': {
      const why = ['picked', 'apps', 'profile', 'provider'].filter((k) => d[k] === true);
      return `restart${d.running === false ? ' (it had stopped)' : ''}${why.length ? ` · ${why.join(', ')} changed` : ''}`;
    }
    case 'idle': return 'closing: idle';
    case 'closed': return `session closed ${s('sessionId')}`.trim();
    case 'error': return `session failed: ${s('error')}`;
    default: return what;
  }
}
