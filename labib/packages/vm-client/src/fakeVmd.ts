/**
 * A scripted labib-vmd for tests: an in-memory Transport whose "program" is a function. It answers each request the way
 * `handlers[method]` says (a value, or a thrown `Rpc` for an error), keeps every request, and can push notifications.
 * Not used by the app.
 */
import type { Transport } from './client';

export class Rpc extends Error {
  constructor(message: string, readonly code: number, readonly kind?: string) { super(message); }
}

export type Handler = (params: Record<string, unknown>) => unknown | Promise<unknown>;

export class FakeVmd implements Transport {
  readonly requests: Array<{ id: number; method: string; params: Record<string, unknown> }> = [];
  handlers: Record<string, Handler> = {};
  ended = false;
  killed = false;
  private lineFn: (line: string) => void = () => undefined;
  private closeFn: (i: { code: number | null; signal: string | null; stderr: string }) => void = () => undefined;

  constructor(handlers: Record<string, Handler> = {}) {
    this.handlers = handlers;
  }

  send(line: string): void {
    const msg = JSON.parse(line) as { id: number; method: string; params: Record<string, unknown> };
    this.requests.push({ id: msg.id, method: msg.method, params: msg.params });
    void this.answer(msg);
  }

  private async answer(msg: { id: number; method: string; params: Record<string, unknown> }): Promise<void> {
    const h = this.handlers[msg.method];
    // a handler that never answers is a silent program
    if (h === undefined) {
      this.lineFn(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `method not found: ${msg.method}` } }));
      return;
    }
    try {
      const result = await h(msg.params);
      if (result === NEVER) return;
      this.lineFn(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: result ?? { ok: true } }));
    } catch (e) {
      const err = e instanceof Rpc ? e : new Rpc(e instanceof Error ? e.message : String(e), -32603);
      this.lineFn(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: err.code, message: err.message, ...(err.kind ? { data: { kind: err.kind } } : {}) } }));
    }
  }

  /** a notification from "labib-vmd" */
  push(method: string, params: unknown): void { this.lineFn(JSON.stringify({ jsonrpc: '2.0', method, params })); }
  /** a raw line (bad JSON, unknown ids) */
  pushRaw(line: string): void { this.lineFn(line); }
  /** the program exits */
  exit(code: number | null = 1, stderr = ''): void { this.closeFn({ code, signal: null, stderr }); }

  onLine(fn: (line: string) => void): void { this.lineFn = fn; }
  onClose(fn: (i: { code: number | null; signal: string | null; stderr: string }) => void): void { this.closeFn = fn; }
  end(): void { this.ended = true; this.exit(0); }
  kill(): void { this.killed = true; this.exit(null); }

  calls(method: string): Array<Record<string, unknown>> { return this.requests.filter((r) => r.method === method).map((r) => r.params); }
}

/** A handler result that makes the fake never answer (for timeouts). */
export const NEVER: unique symbol = Symbol('never');
