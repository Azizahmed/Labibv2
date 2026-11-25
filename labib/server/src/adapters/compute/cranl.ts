import type { CloudBackup, CloudShape } from '@appubot/protocol';
import { E } from '../../errors';
import { sleep } from '../../util';
import type { ComputerProvider, Sandbox, SandboxSpec, SandboxStatus } from './types';

/**
 * CranL sandboxes as the computers (https://docs.cranl.com; REST `https://app.cranl.com/api/v1`; OpenAPI
 * https://app.cranl.com/api/v1/openapi.json, read 2026-11-25). `Authorization: Bearer cranl_sk_...`.
 *
 * What is documented and used here:
 *  - create `POST /sandboxes` {name, image, vcpu, ram_gb, disk_gb, env, labels, keep:true, wait:true, project_id?, idempotency_key}
 *    (https://docs.cranl.com/api/reference/sandboxes.html). `keep: true` makes it persistent: it sleeps when idle, is not deleted.
 *  - get `GET /sandboxes/{id}`; delete `DELETE /sandboxes/{id}` (destructive: answers a `confirmation_required` error whose
 *    `details.confirm_token` is sent back as `?confirm=`; https://docs.cranl.com/sandboxes/lifecycle.html)
 *  - lifecycle `POST /sandboxes/{id}/{start|resume|stop|pause|restart|retry|keepalive}`
 *  - expose a port `POST /sandboxes/{id}/ports` {port, public:true} -> URL `https://<port>-<sandbox id>.sandbox.cranl.net`
 *    (https://docs.cranl.com/sandboxes/preview-urls.html)
 *  - resize `POST /sandboxes/{id}/resize` {vcpu, ram_gb, disk_gb} (disk only grows)
 *  - checkpoints `POST /sandboxes/{id}/checkpoints` {name}; restore `POST /sandboxes/{id}/restore` {checkpoint_id}
 *  - usage `GET /sandboxes/usage` (credit balance, hours the credit lasts)
 *  - limits (https://docs.cranl.com/api/index.html): 30 sandbox creates per minute and 600 commands per minute per account,
 *    300 requests per 60 s per key, 25 running sandboxes at once (2 for a new account). `429 rate_limited` carries `Retry-After`.
 *  - errors: `{ error: { code, message, details, hint } }`.
 *
 * ASSUMPTIONS (the OpenAPI marks every sandbox answer as a free-form object):
 *  1. A sandbox answer has `id` and `status` (running|sleeping|paused|stopped|creating|failed...), maybe wrapped in `sandbox`.
 *  2. The checkpoint list is `GET /sandboxes/checkpoints` (the docs name it; the OpenAPI path list did not show it) and an item has `id`, `name`, `created_at`, `size_bytes`.
 *     A checkpoint's kind is read from its name prefix (`labib-nightly-`, `labib-manual-`).
 *  3. `POST /sandboxes/{id}/rebuild` exists (the API page lists it; OpenAPI does not).
 *  4. A region cannot be chosen per sandbox: it follows the CranL project/account (`riyadh-1` must be the project's region: PLAN.md section 7, question 1).
 *  5. A sandbox's gateway answers on its published port over HTTPS; sleeping ones wake when used.
 */
export interface CranlOptions {
  apiKey: string;
  baseUrl?: string;
  projectId?: string;
  fetch?: typeof fetch;
  /** creates allowed per minute (the account's is 30; stay under) */
  createsPerMinute?: number;
  requestsPerMinute?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** at most `limit` calls in any `windowMs`: the call that would be one too many waits */
export class RateGate {
  private stamps: number[] = [];
  constructor(private limit: number, private windowMs: number, private now: () => number = Date.now, private wait: (ms: number) => Promise<void> = sleep) {}
  async take(): Promise<void> {
    for (;;) {
      const t = this.now();
      this.stamps = this.stamps.filter((s) => t - s < this.windowMs);
      if (this.stamps.length < this.limit) { this.stamps.push(t); return; }
      await this.wait(this.stamps[0]! + this.windowMs - t + 1);
    }
  }
}

const STATUS: Record<string, SandboxStatus> = {
  creating: 'creating', building: 'creating', starting: 'creating', pending: 'creating', running: 'running', ready: 'running',
  sleeping: 'sleeping', sleep: 'sleeping', paused: 'paused', stopped: 'stopped', stopping: 'stopped', failed: 'failed', error: 'failed', deleted: 'deleted',
};

export class CranlProvider implements ComputerProvider {
  readonly name = 'cranl';
  private base: string;
  private f: typeof fetch;
  private creates: RateGate;
  private requests: RateGate;
  constructor(private o: CranlOptions) {
    this.base = (o.baseUrl ?? 'https://app.cranl.com/api/v1').replace(/\/+$/, '');
    this.f = o.fetch ?? ((i, init) => fetch(i, init));
    this.creates = new RateGate(o.createsPerMinute ?? 25, 60_000, o.now, o.sleep);
    this.requests = new RateGate(o.requestsPerMinute ?? 240, 60_000, o.now, o.sleep);
  }

  private async call(method: string, path: string, body?: unknown, opts: { allow404?: boolean; query?: Record<string, string> } = {}): Promise<Record<string, unknown> | null> {
    const q = opts.query ? `?${new URLSearchParams(opts.query).toString()}` : '';
    for (let attempt = 0; ; attempt++) {
      await this.requests.take();
      let res: Response;
      try {
        res = await this.f(`${this.base}${path}${q}`, {
          method, headers: { authorization: `Bearer ${this.o.apiKey}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
          body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120_000),
        });
      } catch (e) { throw E.providerError(`CranL is unreachable: ${(e as Error).message}`); }
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try { json = text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { json = {}; }
      if (res.ok) return json;
      if (res.status === 404 && opts.allow404) return null;
      const err = (json.error ?? {}) as { code?: string; message?: string; details?: { confirm_token?: string } };
      if (res.status === 429 && attempt < 4) {
        const wait = Number(res.headers.get('retry-after') ?? (json as { retry_after_seconds?: number }).retry_after_seconds ?? 5) || 5;
        await (this.o.sleep ?? sleep)(Math.max(1, wait) * 1000);
        continue;
      }
      if (err.code === 'confirmation_required' && err.details?.confirm_token && !opts.query?.confirm) {
        return this.call(method, path, body, { ...opts, query: { ...(opts.query ?? {}), confirm: err.details.confirm_token } });
      }
      throw E.providerError(`CranL ${method} ${path} answered ${res.status} ${err.code ?? ''}: ${err.message ?? text.slice(0, 200)}`);
    }
  }

  private sandbox(json: Record<string, unknown>, port?: number): Sandbox {
    const s = ((json.sandbox as Record<string, unknown> | undefined) ?? json) as { id?: string; status?: string; state?: string };
    const id = String(s.id ?? '');
    if (!id) throw E.providerError('CranL answered a sandbox without an id');
    const status = STATUS[String(s.status ?? s.state ?? '').toLowerCase()] ?? 'unknown';
    return { id, status, publicUrl: port ? `https://${port}-${id}.sandbox.cranl.net` : null };
  }

  async create(spec: SandboxSpec): Promise<Sandbox> {
    await this.creates.take();
    const created = this.sandbox((await this.call('POST', '/sandboxes', {
      name: spec.name.slice(0, 60), image: spec.image, vcpu: spec.shape.cpu, ram_gb: spec.shape.memory, disk_gb: spec.shape.disk, env: spec.env, labels: spec.labels,
      keep: true, wait: true, idempotency_key: spec.idempotencyKey, ...(this.o.projectId ? { project_id: this.o.projectId } : {}),
    }))!);
    await this.call('POST', `/sandboxes/${encodeURIComponent(created.id)}/ports`, { port: spec.port, public: true, label: 'gateway' });
    return { ...created, publicUrl: `https://${spec.port}-${created.id}.sandbox.cranl.net` };
  }

  async get(id: string): Promise<Sandbox | null> {
    const j = await this.call('GET', `/sandboxes/${encodeURIComponent(id)}`, undefined, { allow404: true });
    return j ? this.sandbox(j) : null;
  }
  private async action(id: string, action: string): Promise<Sandbox> {
    return this.sandbox((await this.call('POST', `/sandboxes/${encodeURIComponent(id)}/${action}`, { wait: true }))!);
  }
  start(id: string): Promise<Sandbox> { return this.action(id, 'start'); }
  pause(id: string): Promise<Sandbox> { return this.action(id, 'pause'); }
  stop(id: string): Promise<Sandbox> { return this.action(id, 'stop'); }
  async delete(id: string): Promise<void> { await this.call('DELETE', `/sandboxes/${encodeURIComponent(id)}`, undefined, { allow404: true }); }
  async resize(id: string, shape: CloudShape): Promise<void> {
    await this.call('POST', `/sandboxes/${encodeURIComponent(id)}/resize`, { vcpu: shape.cpu, ram_gb: shape.memory, disk_gb: shape.disk, wait: true });
  }

  private backupOf(c: Record<string, unknown>): CloudBackup {
    const name = String(c.name ?? '');
    return {
      id: String(c.id), kind: name.startsWith('labib-nightly-') ? 'nightly' : 'manual',
      createdAt: typeof c.created_at === 'number' ? c.created_at : Date.parse(String(c.created_at ?? '')) || 0,
      ...(typeof c.size_bytes === 'number' ? { sizeBytes: c.size_bytes } : {}),
    };
  }
  async listBackups(id: string): Promise<CloudBackup[]> {
    const j = await this.call('GET', '/sandboxes/checkpoints', undefined, { query: { sandbox_id: id } });
    const list = ((j?.checkpoints ?? j?.items ?? []) as Record<string, unknown>[]).filter((c) => !c.sandbox_id || c.sandbox_id === id);
    return list.map((c) => this.backupOf(c)).sort((a, b) => b.createdAt - a.createdAt);
  }
  async createBackup(id: string, kind: 'nightly' | 'manual'): Promise<CloudBackup> {
    const j = await this.call('POST', `/sandboxes/${encodeURIComponent(id)}/checkpoints`, { name: `labib-${kind}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}`, wait: true });
    return this.backupOf(((j?.checkpoint as Record<string, unknown> | undefined) ?? j ?? {}) as Record<string, unknown>);
  }
  async deleteBackup(_id: string, backupId: string): Promise<void> { await this.call('DELETE', `/sandboxes/checkpoints/${encodeURIComponent(backupId)}`, undefined, { allow404: true }); }
  async restoreBackup(id: string, backupId: string): Promise<void> { await this.call('POST', `/sandboxes/${encodeURIComponent(id)}/restore`, { checkpoint_id: backupId, wait: true }); }
  async rebuild(id: string): Promise<Sandbox> { return this.sandbox((await this.call('POST', `/sandboxes/${encodeURIComponent(id)}/rebuild`, {}))!); }

  async credit(): Promise<{ balanceUsd: number | null; hoursLeft: number | null } | null> {
    const j = await this.call('GET', '/sandboxes/usage', undefined, { allow404: true });
    if (!j) return null;
    const num = (...keys: string[]): number | null => { for (const k of keys) if (typeof j[k] === 'number') return j[k] as number; return null; };
    return { balanceUsd: num('balance_usd', 'balance', 'credit_usd'), hoursLeft: num('hours_left', 'hours_remaining') };
  }
}
