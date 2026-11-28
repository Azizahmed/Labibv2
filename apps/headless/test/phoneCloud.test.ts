/**
 * A Labib phone with a Labib cloud computer, end to end and in one process: the computer is the headless core as the
 * backend drives it (`/control/bootstrap`, `/control/pairing`), the phone is the app's own logic (labib/mobile/src: the
 * link it scans, the route it takes, `pairWithCode`, `ComputerLink`), and the only thing faked is the network in
 * between (the phone's channel socket goes to the core's own port, with the headers nginx adds). Issue #19: a phone
 * that scanned a cloud computer's QR never connected.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket as NodeWebSocket } from 'ws';
import { directSession, closeRelaySessions, pairWithCode } from '@appubot/client';
import type { DeviceIdentity } from '@appubot/protocol';
import { phonePairLink } from '../../desktop/src/main/core/services/phonePairing';
import { computerFrom } from '../../../labib/mobile/src/core/computers';
import { pairingDevice, parsePairingText, type PairInfo } from '../../../labib/mobile/src/core/pairing';
import { findRoute, realRouteDeps, type RouteDeps } from '../../../labib/mobile/src/core/route';
import { ComputerLink } from '../../../labib/mobile/src/platform/link';
import { cleanup, control, makeHeadless } from './support';

afterEach(async () => {
  closeRelaySessions();
  await cleanup();
});

const PUBLIC = 'https://cab12cd34ef56.c.labib.bot';
const device: DeviceIdentity = { id: 'ph_ownphone1', name: 'Pixel', platform: 'android', appVersion: '0.1.0' };

/** The phone's network: its channel socket reaches the core as it would through nginx (the public Host, the phone's address). */
function network(port: number): RouteDeps {
  const url = `ws://127.0.0.1:${port}/secure`;
  class Through extends NodeWebSocket {
    constructor(u: string) { super(u, { headers: { host: 'cab12cd34ef56.c.labib.bot', 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' } }); }
  }
  return { ...realRouteDeps, cloud: (_public, macKey) => directSession({ url, macKey, cloud: true, WebSocketImpl: Through as never }) };
}

async function started() {
  const h = await makeHeadless({ env: { LABIB_CLOUD_PUBLIC_URL: PUBLIC } });
  expect((await control(h, 'POST', '/bootstrap', { publicUrl: PUBLIC, backendUrl: 'https://run.labib.bot', hostName: 'Aziz’s Labib computer' })).status).toBe(200);
  return h;
}

/** What the desktop shows as a QR for a phone: the backend asks the core for a pairing, the desktop builds the link. */
async function qr(h: Awaited<ReturnType<typeof started>>, phoneId = 'ph_scanned01'): Promise<PairInfo> {
  const r = await control(h, 'POST', '/pairing', { role: 'owner', device: { name: 'Phone', platform: 'ios' } });
  expect(r.status).toBe(200);
  const link = phonePairLink({ hosts: r.json.hosts, port: r.json.port, code: r.json.code, hostName: r.json.hostName, key: r.json.key }, phoneId);
  const parsed = parsePairingText(link);
  if (!parsed.ok) throw new Error(`the phone could not read the link: ${parsed.reason}`);
  return parsed.info;
}

const until = async (test: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); }
};

describe('a phone pairing with a cloud computer from its desktop’s link', () => {
  it('pairs as the id the link names, signs in, and stays; the same phone pairing again takes its place', async () => {
    const h = await started();
    const deps = network(h.port);
    const phone = async (info: PairInfo, id: string) => {
      const route = await findRoute(info, { deps });
      expect(route.kind).toBe('cloud');
      const res = await pairWithCode(route.baseUrl, { code: info.code, device: pairingDevice(device, info, true) }, route.fetch, 5000);
      const conns: string[] = [];
      const link = new ComputerLink(computerFrom(info, res, id), res.token, device, { onConn: (c) => conns.push(c.phase), onEvent: () => undefined, onHello: () => undefined, onHost: () => undefined }, deps);
      await link.start();
      await until(() => conns.includes('connected'));
      return { link, res, conns };
    };

    const first = await phone(await qr(h), 'pc_1');
    expect(h.core.services.devices.list().filter((d) => d.platform === 'android')).toHaveLength(1);
    // still there well after the core's own sign-in wait would have let go a stream that never proved itself
    await new Promise((r) => setTimeout(r, 300));
    expect(first.conns.at(-1)).toBe('connected');

    // the person scans a fresh QR for the same phone: its old place and token go, the new ones work
    first.link.stop();
    const second = await phone(await qr(h), 'pc_2');
    expect(h.core.services.devices.list().filter((d) => d.platform === 'android')).toHaveLength(1);
    expect(second.res.token).not.toBe(first.res.token);
    second.link.stop();
  });
});
