/**
 * The person's computers and the connection to the one in use: the phone's own modules (labib/mobile `core/computers`,
 * `core/route`, `platform/link`), so the extension finds a route, opens the encrypted channel and comes back after a
 * drop exactly as the phone does. Chats and files are read from the computer and kept nowhere else.
 */
import { CLOUD_READY_TIMEOUT_MS, pairWithCode } from '@appubot/client';
import { newId, type DeviceIdentity, type EventName, type MethodName, type Settings as ComputerSettings, type Snapshot } from '@appubot/protocol';
import type { SealedPairing } from '@labib/bridge';
import {
  activeComputer, addComputer, canAdd, computerFrom, noteRoute, parseComputersFile, removeComputer, setActive, type Computer, type ComputersFile,
} from '@labib/mobile/src/core/computers';
import type { Conn } from '@labib/mobile/src/core/conn';
import { cloudAddress, findRoute, type Route, type RouteDeps, type RouteInfo } from '@labib/mobile/src/core/route';
import { applyEvent, emptyData, type Data } from '@labib/mobile/src/core/store';
import { ComputerLink } from '@labib/mobile/src/platform/link';
import { CodedError } from '../shared/failure';
import type { ComputerView } from '../shared/types';

export type Pairing = Pick<SealedPairing, 'code' | 'hosts' | 'port' | 'hostName' | 'connectKey' | 'connectId'>;

export interface ComputersDeps {
  device(): Promise<DeviceIdentity>;
  saveFile(text: string): void;
  saveTokens(t: Record<string, string>): void;
  onChange(): void;
  onEvent(event: EventName, payload: unknown): void;
  onHello(snapshot: Snapshot, resumed: boolean): void;
  /** another computer is in use now, or none */
  onSwitch(): void;
  routeDeps?: RouteDeps;
  /** how long a pairing looks for its computer */
  reachMs?: number;
}
const REACH_MS = 15_000;

/** a message's events are the panel's to keep; the background keeps the lists alone */
const LISTS = /^(bot|thread|system|permission)\.|^group\.(updated|removed)$/;

export class Computers {
  file: ComputersFile;
  link: ComputerLink | null = null;
  conn: Conn | null = null;
  data: Data = emptyData();
  settings: ComputerSettings | null = null;
  private linkId: string | null = null;
  private wanted = false;
  private front = false;
  /** the connection's place in line: an answer of an earlier one changes nothing */
  private turn = 0;

  constructor(private o: ComputersDeps, saved: string | null, private tokens: Record<string, string>) { this.file = parseComputersFile(saved); }

  get active(): Computer | null { return activeComputer(this.file); }
  get connected(): boolean { return this.link?.client?.state === 'connected'; }

  views(): ComputerView[] {
    const active = this.active?.id;
    return this.file.computers.map((c) => ({ id: c.id, name: c.name, cloud: !!cloudAddress(c), active: c.id === active, pairedAt: c.pairedAt }));
  }

  private save(file: ComputersFile): void { this.file = file; this.o.saveFile(JSON.stringify(file)); this.o.onChange(); }

  /* ---------- pairing ---------- */

  async pair(p: Pairing): Promise<Computer> {
    // this browser may be on the computer itself: tried before its address on the network
    const cloud = cloudAddress(p) !== null;
    const info = { hosts: cloud ? p.hosts : [...new Set(['127.0.0.1', ...p.hosts])], port: p.port, hostName: p.hostName, connectKey: p.connectKey, ...(p.connectId ? { connectId: p.connectId } : {}) };
    if (!canAdd(this.file, info)) throw new CodedError('limit');
    const route = await this.reach(info);
    const res = await pairWithCode(route.baseUrl, { code: p.code, device: await this.o.device() }, route.fetch, cloud ? CLOUD_READY_TIMEOUT_MS + 20_000 : 20_000);
    const computer: Computer = { ...computerFrom({ ...info, code: p.code }, res, newId('pc')), ...(route.host ? { lastHost: route.host } : {}) };
    const { file, replacedId } = addComputer(this.file, computer);
    this.tokens = { ...this.tokens, [computer.id]: res.token };
    if (replacedId) delete this.tokens[replacedId];
    this.o.saveTokens(this.tokens);
    this.drop();
    this.save(file);
    this.o.onSwitch();
    this.open();
    return computer;
  }

  /** A computer that opened its way in for this very pairing is on the relay a moment later: it is looked for again for a while. */
  private async reach(info: RouteInfo): Promise<Route> {
    const until = Date.now() + (this.o.reachMs ?? REACH_MS);
    for (;;) {
      try { return await findRoute(info, this.o.routeDeps ? { deps: this.o.routeDeps } : {}); } catch (e) {
        if (Date.now() >= until || !['no_host', 'unreachable', 'connect_failed', 'busy'].includes((e as { code?: string }).code ?? '')) throw e;
        await new Promise((r) => { setTimeout(r, 1000); });
      }
    }
  }

  async use(id: string): Promise<void> {
    if (this.active?.id === id) { this.link?.retryNow(); return; }
    if (!this.file.computers.some((c) => c.id === id)) throw new CodedError('not_found');
    this.drop();
    this.save(setActive(this.file, id));
    this.o.onSwitch();
    this.open();
  }

  /** Forgets a computer here, and asks it to forget this browser when it can hear it. */
  async remove(id: string): Promise<void> {
    const c = this.file.computers.find((x) => x.id === id);
    if (!c) return;
    const active = this.active?.id === id;
    if (active && this.connected) await this.link!.call('devices.revoke', { id: c.deviceId }, { timeoutMs: 4000 }).catch(() => undefined);
    if (active) this.drop();
    delete this.tokens[id];
    this.o.saveTokens(this.tokens);
    this.save(removeComputer(this.file, id));
    if (active) { this.o.onSwitch(); this.open(); }
  }

  async removeAll(): Promise<void> { for (const c of [...this.file.computers].sort((a, b) => Number(b.id === this.active?.id) - Number(a.id === this.active?.id))) await this.remove(c.id); }

  /* ---------- the connection ---------- */

  /** Whether anything needs the line now (background/awake.ts): it is opened and closed by that alone. */
  want(on: boolean): void { this.wanted = on; if (on) this.open(); else this.drop(); }

  setFront(on: boolean): void { this.front = on; this.link?.setForeground(on); }
  retry(): void { if (this.link) this.link.retryNow(); else this.open(); }

  private drop(): void {
    ++this.turn;
    this.link?.stop();
    this.link = null;
    this.linkId = null;
    this.conn = null;
    this.data = emptyData();
    this.settings = null;
    this.o.onChange();
  }

  private open(): void {
    const c = this.active;
    if (!this.wanted || !c || this.linkId === c.id) return;
    const token = this.tokens[c.id];
    if (!token) { this.conn = { phase: 'unauthorized' }; this.o.onChange(); return; }
    this.linkId = c.id;
    const turn = ++this.turn;
    void this.o.device().then((device) => {
      if (turn !== this.turn) return;
      const link: ComputerLink = new ComputerLink(c, token, device, {
        onConn: (conn) => { if (turn !== this.turn) return; this.conn = conn; this.o.onChange(); },
        onEvent: (event, payload) => { if (turn === this.turn) this.took(event, payload); },
        onHello: ({ resumed }) => {
          if (turn !== this.turn) return;
          if (!this.front) link.setForeground(false);
          const s = this.snapshot();
          if (s) this.o.onHello(s, resumed);
        },
        onHost: (host) => { if (turn === this.turn && c.lastHost !== host) { c.lastHost = host; this.save(noteRoute(this.file, c.id, { lastHost: host })); } },
      }, this.o.routeDeps);
      this.link = link;
      void link.start();
    });
  }

  private took(event: EventName | 'hello', payload: unknown): void {
    if (event === 'hello') this.settings = (payload as Snapshot).settings;
    if (event === 'settings.updated') this.settings = payload as ComputerSettings;
    if (event === 'hello' || LISTS.test(event)) this.data = applyEvent(this.data, event, payload);
    if (event !== 'hello') this.o.onEvent(event, payload);
  }

  /** The computer's lists as they are now, in the shape a hello carries them. */
  snapshot(): Snapshot | null {
    const s = this.link?.client?.snapshot;
    if (!s || !this.data.hydrated) return null;
    return { ...s, bots: this.data.bots, threads: this.data.threads, groups: this.data.groups, pendingPermissions: this.data.pending, ...(this.data.system ? { system: this.data.system } : {}), settings: this.settings ?? s.settings };
  }

  call(method: MethodName, params: unknown, o: { timeoutMs?: number } = {}): Promise<unknown> {
    if (!this.link) return Promise.reject(new CodedError('not_connected'));
    return this.link.call(method, params as never, o);
  }

  /** One call to a computer, in use or not: another one is reached for this call alone (a reply on X, routed there). */
  async callOn(id: string, method: MethodName, params: unknown): Promise<unknown> {
    if (this.linkId === id && this.link) {
      if (!this.connected) throw new CodedError('not_connected');
      return this.call(method, params);
    }
    const c = this.file.computers.find((x) => x.id === id);
    const token = this.tokens[id];
    if (!c || !token) throw new CodedError('no_computer');
    const device = await this.o.device();
    let link: ComputerLink | null = null;
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new CodedError('not_connected')), 30_000);
        const end = (f: () => void) => { clearTimeout(timer); f(); };
        link = new ComputerLink(c, token, device, {
          onConn: (conn) => { if (conn.phase === 'offline') end(() => reject(new CodedError('not_connected'))); if (conn.phase === 'unauthorized') end(() => reject(new CodedError('no_computer'))); },
          onEvent: () => undefined, onHello: () => end(resolve), onHost: () => undefined,
        }, this.o.routeDeps);
        void link.start();
      });
      return await link!.call(method, params as never);
    } finally { (link as ComputerLink | null)?.stop(); }
  }
}

