/** The backend's sign-in requests as calls: the extension's side (`RequesterApi`) and the apps' side (`AnswererApi`). */
import { z } from 'zod';
import {
  CreatedRequestSchema, PendingListSchema, PolledRequestSchema, RedeemedSchema, type CreatedRequest, type PendingList, type Redeemed, type RequestDevice,
} from './requests';

const OkSchema = z.object({ ok: z.literal(true) });

export class BridgeApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) { super(message); this.name = 'BridgeApiError'; }
}

export interface ApiOptions { baseUrl: string; fetch?: typeof fetch; token?: () => string | null | undefined }

export async function callApi<S extends z.ZodType>(o: ApiOptions, method: string, path: string, schema: S, body?: unknown, x: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<z.output<S>> {
  const token = o.token?.();
  const limit = AbortSignal.timeout(x.timeoutMs ?? 20_000);
  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(`${o.baseUrl.replace(/\/+$/, '')}${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: x.signal ? AbortSignal.any([x.signal, limit]) : limit,
      credentials: 'omit', cache: 'no-store',
    });
  } catch (e) {
    if (x.signal?.aborted) throw e;
    throw new BridgeApiError(0, 'offline', 'Labib’s server can’t be reached.');
  }
  const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; retryAfter?: number } } | null;
  if (!res.ok) throw new BridgeApiError(res.status, json?.error?.code ?? 'internal', json?.error?.message ?? `Labib’s server answered ${res.status}.`, json?.error?.retryAfter);
  const r = schema.safeParse(json);
  if (!r.success) throw new BridgeApiError(res.status, 'bad_answer', 'Labib’s server gave an answer this app can’t read.');
  return r.data;
}

const held = (wait: number) => (wait + 15) * 1000;

export class RequesterApi {
  constructor(private o: ApiOptions) {}
  create(b: { identifier: string; challenge: string; publicKey: string; device: RequestDevice }): Promise<CreatedRequest> { return callApi(this.o, 'POST', '/v1/auth/app/request', CreatedRequestSchema, b); }
  /** signed in already: ask the account's computers for a pairing */
  connect(b: { challenge: string; publicKey: string; device: RequestDevice }): Promise<CreatedRequest> { return callApi(this.o, 'POST', '/v1/app-requests/connect', CreatedRequestSchema, b); }
  poll(id: string, wait: number, signal?: AbortSignal) { return callApi(this.o, 'POST', '/v1/auth/app/poll', PolledRequestSchema, { id, wait }, { timeoutMs: held(wait), ...(signal ? { signal } : {}) }); }
  redeem(id: string, verifier: string): Promise<Redeemed> { return callApi(this.o, 'POST', '/v1/auth/app/redeem', RedeemedSchema, { id, verifier }); }
  async cancel(id: string, verifier: string): Promise<void> { await callApi(this.o, 'POST', '/v1/auth/app/cancel', OkSchema, { id, verifier }); }
}

export class AnswererApi {
  /** `computer`: a cloud computer, with its backend token; else an app, with its session */
  constructor(private o: ApiOptions & { computer?: boolean }) {}
  private get base() { return this.o.computer ? '/v1/computer/app-requests' : '/v1/app-requests'; }
  list(rev: string | undefined, wait: number, signal?: AbortSignal): Promise<PendingList> { return callApi(this.o, 'POST', `${this.base}/list`, PendingListSchema, { ...(rev !== undefined ? { rev } : {}), wait }, { timeoutMs: held(wait), ...(signal ? { signal } : {}) }); }
  async answer(b: { id: string; approve: boolean; sealed?: string }): Promise<void> { await callApi(this.o, 'POST', `${this.base}/answer`, OkSchema, b); }
}
