/**
 * The Inspector as AppuBot's core asks for it (`InspectorHost`, apps/desktop/src/main/core/context.ts): the hooks the
 * core calls (`session`, `lifecycle`, `call`) and the two gateway methods (`read`, `set`). Whether it is on is kept in
 * `<dataDir>/labib-inspector.json`, so it stays on across restarts; what it recorded is never written anywhere.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { InspectorEvent } from '@appubot/protocol';
import { Recorder, type ReadParams, type ReadResult, type RecorderOptions, type Status } from './recorder';

export const SETTINGS_FILE = 'labib-inspector.json';

export type AcpTrace = (dir: 'send' | 'recv', msg: unknown) => void;

export interface InspectorHostOptions extends RecorderOptions {
  /** where it keeps whether it is on (absent: it starts off every time) */
  dataDir?: string;
  log?: (msg: string) => void;
}

export interface LabibInspector {
  readonly recorder: Recorder;
  session(o: { threadId: string; botId: string; providerId: string; token: string }): { trace?: AcpTrace };
  lifecycle(threadId: string, what: string, data?: Record<string, unknown>): void;
  call(a: { threadId: string; botId: string } | undefined, method: string, params: unknown): ((result: unknown, error?: { code: string; message: string }) => void) | undefined;
  read(p: ReadParams): Promise<ReadResult>;
  set(p: { enabled?: boolean; clear?: boolean; threadId?: string }): Status;
}

export type { InspectorEvent };

export function createInspectorHost(o: InspectorHostOptions = {}): LabibInspector {
  const file = o.dataDir ? join(o.dataDir, SETTINGS_FILE) : undefined;
  const recorder = new Recorder(o);
  recorder.setEnabled(readOn(file));
  return {
    recorder,
    session: ({ threadId, botId, token }) => {
      recorder.noteSession(threadId, botId, token);
      // one closure per session; while off it returns at its first check
      return { trace: (dir, msg) => recorder.acp(threadId, dir, msg) };
    },
    lifecycle: (threadId, what, data) => recorder.life(threadId, what, data),
    call: (a, method, params) => (a && recorder.enabled ? recorder.gateway(a.threadId, a.botId, method, params) : undefined),
    read: (p) => recorder.read(p),
    set: (p) => {
      if (p.enabled !== undefined && p.enabled !== recorder.enabled) {
        recorder.setEnabled(p.enabled);
        if (file) {
          try { writeFileSync(file, `${JSON.stringify({ enabled: p.enabled })}\n`, { mode: 0o600 }); } catch (e) { o.log?.(`inspector: could not save its setting: ${String(e)}`); }
        }
      }
      if (p.clear) recorder.clear(p.threadId);
      return recorder.status();
    },
  };
}

function readOn(file: string | undefined): boolean {
  if (!file) return false;
  try { return (JSON.parse(readFileSync(file, 'utf8')) as { enabled?: unknown }).enabled === true; } catch { return false; }
}
