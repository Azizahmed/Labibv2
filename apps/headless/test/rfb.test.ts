/**
 * The screen source against a small RFB server standing in for Xvnc: the handshake, Raw and CopyRect rectangles, a resized
 * desktop, the "nothing changed" answer, and the picture's size and colours.
 */
import { createServer, type Server, type Socket } from 'node:net';
import jpeg from 'jpeg-js';
import { afterEach, describe, expect, it } from 'vitest';
import { RfbScreen, fit, shrink, xvncScreen } from '../src/rfb';

let server: Server | undefined;
const sockets: Socket[] = [];
afterEach(() => { for (const s of sockets.splice(0)) s.destroy(); server?.close(); server = undefined; });

/** a BGRX picture of one colour */
const solid = (w: number, h: number, [r, g, b]: [number, number, number]): Buffer => {
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) { out[i * 4] = b; out[i * 4 + 1] = g; out[i * 4 + 2] = r; }
  return out;
};

const update = (rects: { x: number; y: number; w: number; h: number; enc: number; data: Buffer }[]): Buffer => {
  const head = Buffer.alloc(4);
  head[0] = 0; head.writeUInt16BE(rects.length, 2);
  return Buffer.concat([head, ...rects.flatMap((r) => {
    const h = Buffer.alloc(12);
    h.writeUInt16BE(r.x, 0); h.writeUInt16BE(r.y, 2); h.writeUInt16BE(r.w, 4); h.writeUInt16BE(r.h, 6); h.writeInt32BE(r.enc, 8);
    return [h, r.data];
  })]);
};

interface Fake { port: number; requests: number; send(b: Buffer): void; formats: Buffer[]; encodings: number[][] }

/** an Xvnc: speaks RFB 3.8 with no security, shows `w`x`h`, answers every update request with `first()` once, then what `send` is given */
async function fakeXvnc(w: number, h: number, first: () => Buffer, opts: { secure?: boolean } = {}): Promise<Fake> {
  const fake: Fake = { port: 0, requests: 0, send: () => undefined, formats: [], encodings: [] };
  server = createServer((s) => {
    sockets.push(s);
    s.write('RFB 003.008\n');
    let step = 0;
    let buf = Buffer.alloc(0);
    fake.send = (b) => s.write(b);
    s.on('data', (d) => {
      buf = Buffer.concat([buf, typeof d === 'string' ? Buffer.from(d) : d]);
      for (;;) {
        if (step === 0) { if (buf.length < 12) return; buf = buf.subarray(12); s.write(Buffer.from(opts.secure ? [1, 2] : [1, 1])); step = 1; continue; }
        if (step === 1) {
          if (buf.length < 1) return;
          buf = buf.subarray(1);
          if (opts.secure) { s.destroy(); return; }
          s.write(Buffer.alloc(4)); step = 2; continue;
        }
        if (step === 2) {
          if (buf.length < 1) return;
          buf = buf.subarray(1);
          const init = Buffer.alloc(24 + 4);
          init.writeUInt16BE(w, 0); init.writeUInt16BE(h, 2); init.writeUInt32BE(4, 20); init.write('test', 24);
          s.write(init); step = 3; continue;
        }
        if (buf.length < 1) return;
        if (buf[0] === 0) { if (buf.length < 20) return; fake.formats.push(Buffer.from(buf.subarray(0, 20))); buf = buf.subarray(20); continue; }
        if (buf[0] === 2) {
          if (buf.length < 4) return;
          const n = buf.readUInt16BE(2);
          if (buf.length < 4 + n * 4) return;
          fake.encodings.push(Array.from({ length: n }, (_, i) => buf.readInt32BE(4 + i * 4)));
          buf = buf.subarray(4 + n * 4); continue;
        }
        if (buf[0] === 3) {
          if (buf.length < 10) return;
          buf = buf.subarray(10);
          if (fake.requests++ === 0) s.write(first());
          continue;
        }
        s.destroy(); return;
      }
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  fake.port = (server.address() as { port: number }).port;
  return fake;
}

const decode = (b64: string) => jpeg.decode(Buffer.from(b64, 'base64'), { useTArray: true });
const close = (a: number, b: number, tol = 12): boolean => Math.abs(a - b) <= tol;

describe('the screen source', () => {
  it('asks Xvnc for 32-bit pixels in Raw, CopyRect and DesktopSize only, and answers a picture of what it showed', async () => {
    const x = await fakeXvnc(64, 32, () => update([{ x: 0, y: 0, w: 64, h: 32, enc: 0, data: solid(64, 32, [200, 30, 30]) }]));
    const src = new RfbScreen({ port: x.port });
    const f = await src.frame({ maxDim: 1600, quality: 0.7, after: -1 });
    expect(f).toMatchObject({ width: 64, height: 32, bounds: { x: 0, y: 0, width: 64, height: 32 } });
    expect(f.seq).toBeGreaterThan(0);
    const img = decode(f.image_base64!);
    expect([img.width, img.height]).toEqual([64, 32]);
    expect(close(img.data[0]!, 200) && close(img.data[1]!, 30) && close(img.data[2]!, 30)).toBe(true);
    // 32 bpp, 24 deep, little-endian, true colour, red at bit 16
    expect([...x.formats[0]!.subarray(4, 8)]).toEqual([32, 24, 0, 1]);
    expect(x.formats[0]!.readUInt16BE(8)).toBe(255);
    expect(x.formats[0]![14]).toBe(16);
    expect(x.encodings[0]).toEqual([1, 0, -223]);
    src.stop();
  });

  it('shrinks to the size asked for, never grows, and keeps the aspect', async () => {
    const x = await fakeXvnc(200, 100, () => update([{ x: 0, y: 0, w: 200, h: 100, enc: 0, data: solid(200, 100, [10, 120, 240]) }]));
    const src = new RfbScreen({ port: x.port });
    const f = await src.frame({ maxDim: 100, quality: 0.5, after: -1 });
    expect([f.width, f.height]).toEqual([100, 50]);
    expect(f.bounds).toMatchObject({ width: 200, height: 100 });
    const img = decode(f.image_base64!);
    expect([img.width, img.height]).toEqual([100, 50]);
    expect(close(img.data[2]!, 240)).toBe(true);
    expect(fit(200, 100, 1600)).toEqual({ width: 200, height: 100 });
    expect(fit(1440, 900, 1024)).toEqual({ width: 1024, height: 640 });
    src.stop();
  });

  it('says nothing changed until an update comes, then sends the new picture with a higher number', async () => {
    const x = await fakeXvnc(32, 32, () => update([{ x: 0, y: 0, w: 32, h: 32, enc: 0, data: solid(32, 32, [255, 255, 255]) }]));
    const src = new RfbScreen({ port: x.port });
    const a = await src.frame({ maxDim: 100, quality: 0.5, after: -1 });
    expect(await src.frame({ maxDim: 100, quality: 0.5, after: a.seq! })).toEqual({ unchanged: true, seq: a.seq });
    // the left half turns black
    x.send(update([{ x: 0, y: 0, w: 16, h: 32, enc: 0, data: solid(16, 32, [0, 0, 0]) }]));
    await new Promise((r) => setTimeout(r, 60));
    const b = await src.frame({ maxDim: 100, quality: 0.9, after: a.seq! });
    expect(b.seq).toBeGreaterThan(a.seq!);
    const img = decode(b.image_base64!);
    expect(img.data[0]!).toBeLessThan(30);
    expect(img.data[(31 * 4)]!).toBeGreaterThan(225);
    src.stop();
  });

  it('copies a rectangle where Xvnc says (scrolling) and follows a resized desktop', async () => {
    const x = await fakeXvnc(40, 20, () => update([
      { x: 0, y: 0, w: 40, h: 10, enc: 0, data: solid(40, 10, [255, 0, 0]) },
      { x: 0, y: 10, w: 40, h: 10, enc: 0, data: solid(40, 10, [0, 0, 255]) },
    ]));
    const src = new RfbScreen({ port: x.port });
    await src.frame({ maxDim: 100, quality: 0.9, after: -1 });
    // the lower half (blue) is copied over the upper
    const src4 = Buffer.alloc(4); src4.writeUInt16BE(0, 0); src4.writeUInt16BE(10, 2);
    x.send(update([{ x: 0, y: 0, w: 40, h: 10, enc: 1, data: src4 }]));
    await new Promise((r) => setTimeout(r, 60));
    let f = await src.frame({ maxDim: 100, quality: 0.9, after: -1 });
    let img = decode(f.image_base64!);
    expect(img.data[2]!).toBeGreaterThan(220);
    expect(img.data[0]!).toBeLessThan(40);
    // the desktop becomes 16x8
    x.send(update([{ x: 0, y: 0, w: 16, h: 8, enc: -223, data: Buffer.alloc(0) }]));
    await new Promise((r) => setTimeout(r, 60));
    f = await src.frame({ maxDim: 100, quality: 0.9, after: -1 });
    expect([f.width, f.height, f.bounds!.width, f.bounds!.height]).toEqual([16, 8, 16, 8]);
    img = decode(f.image_base64!);
    expect([img.width, img.height]).toEqual([16, 8]);
    src.stop();
  });

  it('fails clearly when the screen is not there or asks for a password, and tries again on the next picture', async () => {
    const down = new RfbScreen({ port: 1, timeoutMs: 500 });
    await expect(down.frame({ maxDim: 100, quality: 0.5, after: -1 })).rejects.toThrow();
    server = undefined;
    const locked = await fakeXvnc(8, 8, () => Buffer.alloc(0), { secure: true });
    const src = new RfbScreen({ port: locked.port, timeoutMs: 500 });
    await expect(src.frame({ maxDim: 100, quality: 0.5, after: -1 })).rejects.toThrow(/password/);
    src.stop();
    await expect(src.frame({ maxDim: 100, quality: 0.5, after: -1 })).rejects.toThrow(/stopped/);
  });

  it('makes a fresh source each time live view starts, and nothing connects before the first picture is asked for', async () => {
    const x = await fakeXvnc(8, 8, () => update([{ x: 0, y: 0, w: 8, h: 8, enc: 0, data: solid(8, 8, [1, 2, 3]) }]));
    const make = xvncScreen({ port: x.port });
    const a = make();
    const b = make();
    expect(a).not.toBe(b);
    expect(x.requests).toBe(0);
    a.stop(); b.stop();
  });
});

describe('shrink', () => {
  it('averages the pixels under each new one', () => {
    // two columns, black and white, into one pixel: grey
    const src = Buffer.from([0, 0, 0, 0, 255, 255, 255, 0]);
    const out = shrink(src, 2, 1, 1, 1);
    expect([out[0], out[1], out[2], out[3]]).toEqual([128, 128, 128, 255]);
  });
});
