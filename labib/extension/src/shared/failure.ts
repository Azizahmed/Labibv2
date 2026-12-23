import type { Failure } from './types';

/** An error as it crosses to the panel: its code, its words, never its stack. */
export function failureOf(e: unknown): Failure {
  const x = e as { code?: unknown; message?: unknown; retryAfter?: unknown; name?: unknown } | null;
  const code = typeof x?.code === 'string' && x.code ? x.code : x?.name === 'AbortError' ? 'cancelled' : 'failed';
  return {
    code,
    ...(typeof x?.message === 'string' && x.message ? { message: x.message.slice(0, 500) } : {}),
    ...(typeof x?.retryAfter === 'number' ? { retryAfter: x.retryAfter } : {}),
  };
}
export class CodedError extends Error {
  constructor(public code: string, message = code, public retryAfter?: number) { super(message); this.name = 'CodedError'; }
}
