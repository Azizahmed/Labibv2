/**
 * The cloud computer's screen for live view (`CoreDeps.liveScreen`, apps/desktop/src/main/core/context.ts: "an RFB client
 * to its own Xvnc, in its gateway"). A small RFB 3.8 client (RFC 6143) for the one display the image runs: Xvnc on :1,
 * on a socket file only its own user and the core open (`labib-computer`; a port on localhost in tests). It keeps the framebuffer up to date with Raw and CopyRect
 * rectangles and answers `ScreenSource.frame` with the newest picture as a JPEG, shrunk to the size asked for.
 *
 * Only what live view needs: no input (that goes through the computer-use backend's desktop scope, `ComputerService.userAct`),
 * no cursor (the picture has the pointer in it, as Xvnc draws it when the client asks for no cursor shape), no encodings but
 * Raw, CopyRect and DesktopSize. Nothing runs until the first `frame`; `stop` closes the socket.
 */
import { connect as netConnect, type Socket } from 'node:net';
import jpeg from 'jpeg-js';
import type { ScreenFrame, ScreenSource } from '../../desktop/src/main/core/context';

export interface RfbOptions {
  host?: string;
  port: number;
  /** the screen's socket file, instead of the host and port */
  path?: string;
  /** how long the handshake may take (default 8 s) */
  timeoutMs?: number;
  /** opens the socket (tests) */
  connect?: (port: number, host: string) => Socket;
  log?: (msg: string) => void;
}

const ENC_RAW = 0;
const ENC_COPYRECT = 1;
const ENC_DESKTOP_SIZE = -223;

/** a reader over a stream: `read(n)` resolves with the next n bytes, whenever they have arrived */
class ByteReader {
  private chunks: Buffer[] = [];
  private have = 0;
  private waiter: { n: number; resolve: (b: Buffer) => void; reject: (e: Error) => void } | null = null;
  private error: Error | null = null;

  push(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.have += chunk.length;
    this.serve();
  }

  fail(e: Error): void {
    this.error = e;
    const w = this.waiter;
    this.waiter = null;
    w?.reject(e);
  }

  read(n: number): Promise<Buffer> {
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => {
      this.waiter = { n, resolve, reject };
      this.serve();
    });
  }

  private serve(): void {
    const w = this.waiter;
    if (!w || this.have < w.n) return;
    this.waiter = null;
    const all = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
    const out = Buffer.from(all.subarray(0, w.n));
    const rest = all.subarray(w.n);
    this.chunks = rest.length ? [rest] : [];
    this.have = rest.length;
    w.resolve(out);
  }
}

/** a picture of `src` (BGRX, `sw`x`sh`) at `dw`x`dh`, each new pixel the average of the old ones under it (RGBA out) */
export function shrink(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Buffer {
  const out = Buffer.alloc(dw * dh * 4);
  const fx = sw / dw;
  const fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor(y * fy);
    const y1 = Math.max(y0 + 1, Math.min(sh, Math.ceil((y + 1) * fy)));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor(x * fx);
      const x1 = Math.max(x0 + 1, Math.min(sw, Math.ceil((x + 1) * fx)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * sw + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) { b += src[i]!; g += src[i + 1]!; r += src[i + 2]!; n++; }
      }
      const o = (y * dw + x) * 4;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = 255;
    }
  }
  return out;
}

/** `size` fitted so its long edge is at most `maxDim` (never bigger than it is) */
export function fit(width: number, height: number, maxDim: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (!maxDim || long <= maxDim) return { width, height };
  const k = maxDim / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export class RfbScreen implements ScreenSource {
  private sock: Socket | null = null;
  private ready: Promise<void> | null = null;
  private stopped = false;
  private width = 0;
  private height = 0;
  /** BGRX, 4 bytes a pixel, as the server was asked to send it */
  private fb: Buffer = Buffer.alloc(0);
  /** counts the updates that changed the picture */
  private seq = 0;
  private waiters: (() => void)[] = [];

  constructor(private o: RfbOptions) {}

  private log(m: string): void { this.o.log?.(`rfb: ${m}`); }

  /** the connection, made on first use (and again after it broke) */
  private open(): Promise<void> {
    if (this.stopped) return Promise.reject(new Error('the screen source was stopped'));
    this.ready ??= this.handshake().catch((e) => { this.ready = null; this.sock?.destroy(); this.sock = null; throw e; });
    return this.ready;
  }

  private async handshake(): Promise<void> {
    const sock = (this.o.connect ?? ((p, h) => (this.o.path ? netConnect(this.o.path) : netConnect(p, h))))(this.o.port, this.o.host ?? '127.0.0.1');
    this.sock = sock;
    const reader = new ByteReader();
    sock.on('data', (d) => reader.push(typeof d === 'string' ? Buffer.from(d) : d));
    const dead = (e?: Error): void => {
      reader.fail(e ?? new Error('the screen connection closed'));
      if (this.sock === sock) { this.sock = null; this.ready = null; }
      for (const w of this.waiters.splice(0)) w();
    };
    sock.on('error', (e) => dead(e));
    sock.on('close', () => dead());
    sock.setNoDelay(true);
    const timer = setTimeout(() => dead(new Error('the screen did not answer')), this.o.timeoutMs ?? 8000);
    try {
      const version = (await reader.read(12)).toString('latin1');
      if (!/^RFB \d{3}\.\d{3}\n$/.test(version)) throw new Error('not an RFB server');
      sock.write('RFB 003.008\n');
      const count = (await reader.read(1))[0]!;
      if (count === 0) {
        const len = (await reader.read(4)).readUInt32BE(0);
        throw new Error(`the screen refused: ${(await reader.read(Math.min(len, 512))).toString('utf8')}`);
      }
      const types = [...(await reader.read(count))];
      if (!types.includes(1)) throw new Error('the screen asks for a password (this display is meant to have none, on localhost)');
      sock.write(Buffer.from([1]));
      if ((await reader.read(4)).readUInt32BE(0) !== 0) throw new Error('the screen refused the connection');
      sock.write(Buffer.from([1])); // shared: another viewer (the desktop link) may be on it too
      const init = await reader.read(24);
      this.resize(init.readUInt16BE(0), init.readUInt16BE(2));
      await reader.read(init.readUInt32BE(20)); // its name
      // 32 bits a pixel, little-endian B G R X; Raw, CopyRect and DesktopSize
      const fmt = Buffer.alloc(20);
      fmt[0] = 0; fmt[4] = 32; fmt[5] = 24; fmt[6] = 0; fmt[7] = 1;
      fmt.writeUInt16BE(255, 8); fmt.writeUInt16BE(255, 10); fmt.writeUInt16BE(255, 12);
      fmt[14] = 16; fmt[15] = 8; fmt[16] = 0;
      sock.write(fmt);
      const enc = Buffer.alloc(4 + 12);
      enc[0] = 2; enc.writeUInt16BE(3, 2);
      enc.writeInt32BE(ENC_COPYRECT, 4); enc.writeInt32BE(ENC_RAW, 8); enc.writeInt32BE(ENC_DESKTOP_SIZE, 12);
      sock.write(enc);
      this.request(false);
      void this.listen(reader).catch((e) => { this.log(`stopped: ${(e as Error).message}`); sock.destroy(); });
    } finally {
      clearTimeout(timer);
    }
  }

  private resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.fb = Buffer.alloc(width * height * 4);
  }

  /** FramebufferUpdateRequest for the whole display */
  private request(incremental: boolean): void {
    const m = Buffer.alloc(10);
    m[0] = 3; m[1] = incremental ? 1 : 0;
    m.writeUInt16BE(this.width, 6); m.writeUInt16BE(this.height, 8);
    this.sock?.write(m);
  }

  private async listen(r: ByteReader): Promise<void> {
    for (;;) {
      const type = (await r.read(1))[0]!;
      if (type === 0) {
        const head = await r.read(3);
        const n = head.readUInt16BE(1);
        let resized = false;
        for (let i = 0; i < n; i++) {
          const h = await r.read(12);
          const x = h.readUInt16BE(0), y = h.readUInt16BE(2), w = h.readUInt16BE(4), hh = h.readUInt16BE(6), enc = h.readInt32BE(8);
          if (enc === ENC_RAW) {
            const px = await r.read(w * hh * 4);
            for (let row = 0; row < hh; row++) {
              if (y + row >= this.height) break;
              const len = Math.max(0, Math.min(w, this.width - x)) * 4;
              px.copy(this.fb, ((y + row) * this.width + x) * 4, row * w * 4, row * w * 4 + len);
            }
          } else if (enc === ENC_COPYRECT) {
            const s = await r.read(4);
            const sx = s.readUInt16BE(0), sy = s.readUInt16BE(2);
            const rows = Array.from({ length: hh }, (_, row) => Buffer.from(this.fb.subarray(((sy + row) * this.width + sx) * 4, ((sy + row) * this.width + sx + w) * 4)));
            rows.forEach((line, row) => line.copy(this.fb, ((y + row) * this.width + x) * 4));
          } else if (enc === ENC_DESKTOP_SIZE) {
            this.resize(w, hh);
            resized = true;
          } else {
            throw new Error(`an encoding nobody asked for (${enc})`);
          }
        }
        if (n > 0 || resized) { this.seq++; for (const w of this.waiters.splice(0)) w(); }
        this.request(!resized);
      } else if (type === 1) {
        const h = await r.read(5);
        await r.read(h.readUInt16BE(3) * 6);
      } else if (type === 2) {
        // bell
      } else if (type === 3) {
        const h = await r.read(7);
        await r.read(h.readUInt32BE(3));
      } else {
        throw new Error(`a message nobody expected (${type})`);
      }
    }
  }

  async frame(o: { maxDim: number; quality: number; after: number }): Promise<ScreenFrame> {
    await this.open();
    // the first picture of a fresh connection is still coming: wait for it (the next update, at most a second or two)
    if (this.seq === 0) await this.next(3000);
    if (o.after >= 0 && o.after === this.seq) return { unchanged: true, seq: this.seq };
    const size = fit(this.width, this.height, o.maxDim);
    const rgba = shrink(this.fb, this.width, this.height, size.width, size.height);
    const q = Math.round(Math.min(1, Math.max(0.1, o.quality)) * 100);
    const jpg = jpeg.encode({ data: rgba, width: size.width, height: size.height }, q);
    return {
      seq: this.seq, image_base64: Buffer.from(jpg.data).toString('base64'), width: size.width, height: size.height,
      bounds: { x: 0, y: 0, width: this.width, height: this.height },
    };
  }

  private next(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      this.waiters.push(() => { clearTimeout(t); resolve(); });
    });
  }

  stop(): void {
    this.stopped = true;
    this.sock?.destroy();
    this.sock = null;
    for (const w of this.waiters.splice(0)) w();
  }
}

/** `CoreDeps.liveScreen` for an Xvnc on this machine: a fresh source each time live view starts watching */
export function xvncScreen(o: { host?: string; port: number; path?: string; log?: (m: string) => void }): () => ScreenSource {
  return () => new RfbScreen(o);
}
