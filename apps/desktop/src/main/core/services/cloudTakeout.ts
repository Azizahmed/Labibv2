/**
 * LABIB: "Download my agents and files" (docs/HOME-PLAN.md, part 1): everything on the person's cloud computer (or a
 * team's), as one zip in this computer's Downloads. Above all for a plan that ended: the backend then opens the stopped
 * computer for the copy only, and nothing runs there.
 *
 * It opens the computer, has it pack its zip (cloudExport.ts, no secrets in it) and brings the zip down in pieces
 * through the end-to-end channel. A piece that fails is asked for again, so a connection that drops costs one piece;
 * the file gets its name only once it is whole.
 */
import { closeSync, mkdirSync, openSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { CLOUD_READY_TIMEOUT_MS, GatewayClient, cloudDirectUrl, directSession, pathOfUrl } from '@appubot/client';
import { fromBase64Url, type CloudComputer, type CloudConnection, type CloudTakeout as Takeout } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg, RpcError } from '../util';
import { uniquePath } from './files';

const PIECE = 8 * 1024 * 1024;
const PIECE_TRIES = 6;
/** the computer has this long to open, and this long to pack its zip */
const OPEN_MS = 6 * 60_000;
const PACK_MS = 60 * 60_000;
const LOOK_EVERY_MS = 2_000;

/** the open cloud computer, as the download needs it */
export interface TakeoutLink {
  pack(): Promise<{ fileId: string; size: number }>;
  piece(fileId: string, from: number, to: number): Promise<Uint8Array>;
  close(): void;
}
/** the cloud computer refused this computer: its pairing there is gone */
export class LinkRefused extends Error {}

export interface TakeoutOptions {
  /** ask the backend to open the computer, and read how far it is */
  open(team?: string): Promise<CloudComputer>;
  computer(team?: string): Promise<CloudComputer>;
  connection(team?: string): CloudConnection | null;
  pair(team?: string): Promise<unknown>;
  forgetLink(team?: string): unknown;
  link?: (info: CloudConnection) => Promise<TakeoutLink>;
  onChange(t: Takeout | undefined): void;
  lookEveryMs?: number;
  retryAfterMs?: number;
}

const usable = (c: CloudComputer): boolean => c.copy?.state === 'ready' || c.state === 'running';

export class CloudTakeout {
  private now: Takeout | undefined;
  private turn = 0;

  constructor(private ctx: CoreCtx, private o: TakeoutOptions) {}

  get active(): boolean { return !!this.now && this.now.step !== 'done' && this.now.step !== 'failed'; }

  /** One at a time: asked again while one runs, the same one goes on. */
  start(team?: string): Takeout {
    if (this.active) {
      if (this.now!.team !== team) throw new RpcError('conflict', 'Another download is running. Wait for it to finish, then try again.');
      return this.now!;
    }
    const turn = ++this.turn;
    this.say(turn, { step: 'opening' }, team);
    void this.run(turn, team).catch((e) => {
      if (turn !== this.turn) return;
      this.ctx.log.warn('cloud: downloading what is on the cloud computer failed', errMsg(e));
      this.say(turn, { step: 'failed', error: errMsg(e) }, team);
    });
    return this.now!;
  }

  /** Stop it, or put its last word away. */
  clear(): void {
    this.turn++;
    if (!this.now) return;
    this.now = undefined;
    this.o.onChange(undefined);
  }

  private say(turn: number, t: Omit<Takeout, 'team'>, team?: string): void {
    if (turn !== this.turn) return;
    this.now = { ...t, ...(team ? { team } : {}) };
    this.o.onChange(this.now);
  }

  private async run(turn: number, team?: string): Promise<void> {
    const on = (): boolean => turn === this.turn;
    await this.opened(await this.o.open(team), on, team);
    if (!on()) return;
    const link = await this.linked(team);
    try {
      if (!on()) return;
      this.say(turn, { step: 'packing' }, team);
      const zip = await link.pack();
      if (!on()) return;
      const path = await this.fetch(link, zip, on, (received) => this.say(turn, { step: 'downloading', received, size: zip.size }, team));
      if (path) this.say(turn, { step: 'done', size: zip.size, path }, team);
    } finally { link.close(); }
  }

  private async opened(first: CloudComputer, on: () => boolean, team?: string): Promise<void> {
    const until = Date.now() + OPEN_MS;
    for (let c = first; on() && !usable(c); ) {
      if (c.copy?.state === 'closed' || !['on-hold', 'export-only', 'waking', 'asleep', 'stopped'].includes(c.state)) throw new Error(c.message ?? 'Your cloud computer couldn’t be opened this time. Nothing was lost; try again in a moment.');
      if (Date.now() > until) throw new Error('Your cloud computer is taking a while to open. Try again in a moment.');
      await new Promise((r) => setTimeout(r, this.o.lookEveryMs ?? LOOK_EVERY_MS));
      // a read that fails (the network, for a moment) is made again
      if (on()) c = await this.o.computer(team).catch(() => c);
    }
  }

  private async linked(team?: string): Promise<TakeoutLink> {
    const make = this.o.link ?? openLink(this.ctx);
    const info = async (): Promise<CloudConnection> => {
      let c = this.o.connection(team);
      if (!c) { await this.o.pair(team); c = this.o.connection(team); }
      if (!c) throw new Error('This computer couldn’t connect to your cloud computer. Try again in a moment.');
      return c;
    };
    try { return await make(await info()); } catch (e) {
      if (!(e instanceof LinkRefused)) throw e;
      this.o.forgetLink(team);
      return make(await info());
    }
  }

  private async fetch(link: TakeoutLink, zip: { fileId: string; size: number }, on: () => boolean, progress: (received: number) => void): Promise<string | null> {
    const dir = this.ctx.deps.downloadsDir?.() ?? join(homedir(), 'Downloads');
    mkdirSync(dir, { recursive: true });
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const part = uniquePath(dir, `Labib ${day}.zip.part`);
    const fd = openSync(part, 'wx', 0o600);
    let whole = false;
    try {
      let at = 0;
      progress(0);
      while (at < zip.size) {
        if (!on()) return null;
        const to = Math.min(at + PIECE, zip.size);
        const bytes = await this.piece(link, zip.fileId, at, to, on);
        if (!bytes) return null;
        try { for (let n = 0; n < bytes.length; ) n += writeSync(fd, bytes, n); } catch (e) {
          if ((e as { code?: string }).code === 'ENOSPC') throw new Error('There isn’t enough free space on this computer for the download. Make room, then try again.');
          throw e;
        }
        at = to;
        if (!on()) return null; // stopped during the last piece too: nothing is left behind
        progress(at);
      }
      whole = true;
    } finally {
      closeSync(fd);
      if (!whole) rmSync(part, { force: true });
    }
    const got = statSync(part).size;
    if (got !== zip.size) { rmSync(part, { force: true }); throw new Error(`The download came to ${got} bytes instead of ${zip.size}. Try again.`); }
    const path = uniquePath(dir, `Labib ${day}.zip`);
    renameSync(part, path);
    this.ctx.log.info(`cloud: downloaded what is on the cloud computer, ${zip.size} bytes`);
    return path;
  }

  private async piece(link: TakeoutLink, fileId: string, from: number, to: number, on: () => boolean): Promise<Uint8Array | null> {
    for (let n = 1; ; n++) {
      if (!on()) return null;
      try {
        const b = await link.piece(fileId, from, to);
        if (b.length !== to - from) throw new Error(`a piece came to ${b.length} bytes instead of ${to - from}`);
        return b;
      } catch (e) {
        if (n >= PIECE_TRIES) throw e;
        await new Promise((r) => setTimeout(r, Math.min(30_000, (this.o.retryAfterMs ?? 1_000) * 2 ** (n - 1))));
      }
    }
  }
}

/** its own connection to the cloud computer: held to the end, so the computer isn't closed as unused meanwhile */
const openLink = (ctx: CoreCtx) => async (info: CloudConnection): Promise<TakeoutLink> => {
  const macKey = fromBase64Url(info.key);
  if (!macKey || macKey.length !== 32) throw new LinkRefused('the cloud computer’s key is missing');
  const session = () => directSession({ url: cloudDirectUrl(info.publicUrl), macKey, cloud: true, WebSocketImpl: WebSocket as never });
  const client = new GatewayClient({
    baseUrl: info.publicUrl, token: info.token,
    device: { id: info.deviceId, name: ctx.deps.hostName, platform: 'desktop', appVersion: ctx.deps.version },
    connectTimeoutMs: CLOUD_READY_TIMEOUT_MS + 10_000,
    openSocket: (u) => session().openSocket(pathOfUrl(u)),
  });
  const close = (): void => { client.close(); session().close(); };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new Error('Your cloud computer didn’t answer. Try again in a moment.')); }, CLOUD_READY_TIMEOUT_MS + 20_000);
      const off = client.onState((s, err) => {
        if (s === 'connected') { clearTimeout(timer); off(); resolve(); }
        else if (s === 'unauthorized' || s === 'incompatible') { clearTimeout(timer); off(); reject(s === 'unauthorized' ? new LinkRefused(err ?? s) : new Error(err ?? s)); }
      });
      client.connect();
    });
  } catch (e) { close(); throw e; }
  return {
    pack: () => client.call('cloud.export', {}, { timeoutMs: PACK_MS }),
    piece: async (id, from, to) => {
      const r = await session().request({ method: 'GET', path: `/files/${encodeURIComponent(id)}?download=1`, headers: { authorization: `Bearer ${info.token}`, range: `bytes=${from}-${to - 1}` } });
      if (r.status !== 206) throw new Error(`The download failed (${r.status}).`);
      return r.body;
    },
    close,
  };
};
