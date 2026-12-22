import {
  ControlBootstrapResponseSchema, ControlDevicesRestoreResponseSchema, ControlDevicesSnapshotSchema, ControlPairingResponseSchema, ControlPrepareResponseSchema, type ControlDevicesSnapshot,
} from '@appubot/protocol';
import { E } from '../../errors';
import type { ComputerControl, ControlTarget } from './types';

/**
 * Talks to a computer's control API over HTTPS at `<publicUrl>/control/...` with `Authorization: Bearer <controlToken>`
 * (protocol `cloud.ts`, section 5.7; `CloudDeps.controlToken` in apps/desktop/src/main/core/context.ts: "what the backend
 * must send the control API (`Authorization: Bearer`)").
 *
 * Documented by schema in the protocol: bootstrap, pairing, state, prepare, locale, members/revoke, members/role,
 * devices/save, devices/restore.
 * ASSUMED (no schema exists): `POST /control/devices/revoke {id}` and `POST /control/desktop {ttlSec}` -> `{websocketUrl}`.
 * The computer side (`apps/headless`, phase 6) must serve them; the closed-source AppuBot one did, in some form.
 * A sleeping sandbox wakes on the request, so callers wake it first and wait.
 */
export class HttpControl implements ComputerControl {
  constructor(private f: typeof fetch = (i, init) => fetch(i, init)) {}

  private async post(c: ControlTarget, path: string, body: unknown, timeoutMs = 30_000): Promise<unknown> {
    let res: Response;
    try {
      res = await this.f(`${c.publicUrl.replace(/\/+$/, '')}/control${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${c.controlToken}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) { throw E.providerError(`the computer is unreachable: ${(e as Error).message}`); }
    const text = await res.text();
    if (!res.ok) throw E.providerError(`the computer's control API answered ${res.status} for ${path}: ${text.slice(0, 160)}`);
    try { return text ? JSON.parse(text) : {}; } catch { return {}; }
  }

  async bootstrap(c: ControlTarget, req: Parameters<ComputerControl['bootstrap']>[1]) {
    return ControlBootstrapResponseSchema.parse(await this.post(c, '/bootstrap', req, 60_000));
  }
  async pairing(c: ControlTarget, req: Parameters<ComputerControl['pairing']>[1]) {
    return ControlPairingResponseSchema.parse(await this.post(c, '/pairing', {
      role: req.role, device: { name: req.device.name, platform: req.device.platform }, ...(req.ttlSec ? { ttlSec: req.ttlSec } : {}), ...(req.member ? { member: req.member } : {}),
    }));
  }
  async prepare(c: ControlTarget, req: Parameters<ComputerControl['prepare']>[1]) { return ControlPrepareResponseSchema.parse(await this.post(c, '/prepare', req, 120_000)); }
  async state(c: ControlTarget, req: Parameters<ComputerControl['state']>[1]) { await this.post(c, '/state', req); }
  async locale(c: ControlTarget, req: Parameters<ComputerControl['locale']>[1]) { await this.post(c, '/locale', req); }
  async revokeMember(c: ControlTarget, memberId: string) { await this.post(c, '/members/revoke', { memberId }); }
  async suspendMember(c: ControlTarget, memberId: string, suspended: boolean) { await this.post(c, '/members/suspend', { memberId, suspended }); }
  async memberRole(c: ControlTarget, memberId: string, role: 'owner' | 'full') { await this.post(c, '/members/role', { memberId, role }); }
  async revokeDevice(c: ControlTarget, deviceId: string, person?: boolean) { await this.post(c, '/devices/revoke', { id: deviceId, ...(person ? { person } : {}) }); }
  async saveDevices(c: ControlTarget) { return ControlDevicesSnapshotSchema.parse(await this.post(c, '/devices/save', {})); }
  async restoreDevices(c: ControlTarget, snapshot: ControlDevicesSnapshot) { return ControlDevicesRestoreResponseSchema.parse(await this.post(c, '/devices/restore', { snapshot })); }
  async desktop(c: ControlTarget, ttlSeconds: number) {
    const r = (await this.post(c, '/desktop', { ttlSec: ttlSeconds })) as { websocketUrl?: string; pageUrl?: string };
    if (!r.websocketUrl) throw E.providerError('the computer gave no desktop link');
    // the high-definition view (voxl), when the computer runs it
    return { websocketUrl: r.websocketUrl, ...(typeof r.pageUrl === 'string' && r.pageUrl.startsWith('https://') ? { pageUrl: r.pageUrl } : {}) };
  }
}
