import { describe, expect, test, vi } from 'vitest';
import { Speaker, type SpeakerVoice, type StreamedSpeech } from './speaker';

function fakeStreamVoice() {
  const created: {
    text: string;
    resolveReady: (v: { streamed: true } | { streamed: false; clip: number; durationMs: number }) => void;
    rejectReady: (e: unknown) => void;
    playCalls: number;
    cancelCalls: number;
    finishPlay: () => void;
    emitLevel: (db: number) => void;
  }[] = [];

  const make = vi.fn<SpeakerVoice['make']>(async () => ({ clip: 99, durationMs: 250 }));
  const play = vi.fn<SpeakerVoice['play']>(() => {});
  const drop = vi.fn<SpeakerVoice['drop']>(() => {});
  const stop = vi.fn<SpeakerVoice['stop']>(() => {});
  let playbackCb: Parameters<SpeakerVoice['onPlayback']>[0] = () => {};

  const voice: SpeakerVoice = {
    make,
    stream: (part) => {
      let resReady!: (v: { streamed: true } | { streamed: false; clip: number; durationMs: number }) => void;
      let rejReady!: (e: unknown) => void;
      let resPlay: (() => void) | null = null;
      let levelCb: ((db: number) => void) | null = null;

      const rec = {
        text: part.text,
        resolveReady: (v: { streamed: true } | { streamed: false; clip: number; durationMs: number }) => resReady(v),
        rejectReady: (e: unknown) => rejReady(e),
        playCalls: 0,
        cancelCalls: 0,
        finishPlay: () => resPlay?.(),
        emitLevel: (db: number) => levelCb?.(db),
      };
      created.push(rec);

      const st: StreamedSpeech = {
        ready: new Promise((res, rej) => {
          resReady = res;
          rejReady = rej;
        }),
        play: (onLevel) => {
          rec.playCalls++;
          levelCb = onLevel;
          return new Promise<void>((res) => { resPlay = res; });
        },
        cancel: () => {
          rec.cancelCalls++;
          resPlay?.();
        },
      };
      return st;
    },
    play: (clip) => {
      play(clip);
      queueMicrotask(() => playbackCb({ clip, state: 'end', db: -20 }));
    },
    drop,
    stop,
    duck: () => {},
    onPlayback: (fn) => {
      playbackCb = fn;
      return () => {};
    },
  };

  return { voice, created, make, play, drop, stop };
}

describe('Speaker streamed playback', () => {
  test('starts playing immediately on first chunk and prefetches next part once first stream arrives', async () => {
    const h = fakeStreamVoice();
    const sp = new Speaker(h.voice);
    const starts: string[] = [];
    const idles: string[] = [];
    sp.on({
      start: (_o, text) => starts.push(text),
      idle: (o) => idles.push(o),
    });

    sp.enqueue('m1', 'First streamed clause.', 'en', { live: true });
    sp.enqueue('m1', 'Second sentence follows right behind it here.', 'en', { live: true });
    // Second stream does not contend before the first stream has received its opening chunk
    expect(h.created).toHaveLength(1);
    expect(h.make).not.toHaveBeenCalled();

    h.created[0]!.resolveReady({ streamed: true });
    await vi.waitFor(() => expect(starts).toEqual(['First streamed clause.']));
    expect(h.created[0]!.playCalls).toBe(1);
    expect(h.created).toHaveLength(2);

    h.created[0]!.emitLevel(-15);
    expect(sp.state.level).toBeGreaterThan(0);

    h.created[1]!.resolveReady({ streamed: true });
    h.created[0]!.finishPlay();
    await vi.waitFor(() => expect(starts).toHaveLength(2));
    expect(h.created[1]!.playCalls).toBe(1);

    h.created[1]!.finishPlay();
    await vi.waitFor(() => expect(idles).toEqual(['m1']));
    expect(sp.state.owner).toBeNull();
  });

  test('cancels active and prefetched streams on stop()', async () => {
    const h = fakeStreamVoice();
    const sp = new Speaker(h.voice);

    sp.enqueue('m1', 'Playing now.', 'en', { live: true });
    sp.enqueue('m1', 'Prefetched next.', 'en', { live: true });
    h.created[0]!.resolveReady({ streamed: true });
    await vi.waitFor(() => expect(h.created[0]!.playCalls).toBe(1));

    sp.stop('m1');
    expect(h.created[0]!.cancelCalls).toBe(1);
    expect(h.created[1]!.cancelCalls).toBe(1);
    expect(h.stop).toHaveBeenCalled();
  });

  test('falls back smoothly when server returns non-streamed WAV clip', async () => {
    const h = fakeStreamVoice();
    const sp = new Speaker(h.voice);
    const idles: string[] = [];
    sp.on({ idle: (o) => idles.push(o) });

    sp.enqueue('m1', 'Fallback answer.', 'en', { live: true });
    h.created[0]!.resolveReady({ streamed: false, clip: 7, durationMs: 200 });

    await vi.waitFor(() => expect(h.play).toHaveBeenCalledWith(7));
    await vi.waitFor(() => expect(idles).toEqual(['m1']));
  });
});
