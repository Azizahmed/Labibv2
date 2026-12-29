import { describe, expect, it } from 'vitest';
import { Room } from '../src/room';

const soon = () => new Promise((r) => setTimeout(r, 5));

describe('room for large things', () => {
  it('lets in what fits, and the next in order as room is given back', async () => {
    const room = new Room(10, 5000);
    const a = (await room.take(6))!;
    const b = (await room.take(4))!;
    const came: string[] = [];
    const c = room.take(5).then((r) => { came.push('c'); return r!; });
    const d = room.take(1).then((r) => { came.push('d'); return r!; });
    b(); b();
    await soon();
    // 4 are free: too few for c, and d doesn't pass it
    expect(came).toEqual([]);
    a();
    await Promise.all([c, d]);
    expect(came).toEqual(['c', 'd']);
  });

  it('gives up after its time, or when who asked is gone, and those behind move up', async () => {
    const room = new Room(10, 30);
    const a = (await room.take(8))!;
    const gone = new AbortController();
    const big = room.take(10, gone.signal);
    const small = room.take(2);
    gone.abort();
    expect(await big).toBeNull();
    expect(await small).toBeTypeOf('function');
    expect(await room.take(1)).toBeNull();
    expect(await room.take(1, gone.signal)).toBeNull();
    a();
    expect(await room.take(8)).toBeTypeOf('function');
  });

  it('takes one larger than all of it alone', async () => {
    const room = new Room(10, 20);
    const all = (await room.take(50))!;
    expect(await room.take(1)).toBeNull();
    all();
    expect(await room.take(1)).toBeTypeOf('function');
  });
});
