import { describe, expect, it, vi } from 'vitest';
import { isEchoDuplicate, TurnSegmenter } from '../src/meetingTurn';
import { startMeetingHearing, type MeetingWorkerLike } from '../src/meeting';
import type { FromMeetingWorker, ToMeetingWorker } from '../src/meetingWorker';

function tone(samples: number, amp = 0.2): Int16Array {
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i++) out[i] = Math.round(Math.sin(i * 0.2) * amp * 32767);
  return out;
}

const silence = (samples: number): Int16Array => new Int16Array(samples);

describe('TurnSegmenter', () => {
  it('splits turns after trailing silence', () => {
    const seg = new TurnSegmenter({ mode: 'in-person', hangoverMs: 500, minTurnMs: 200 });
    expect(seg.push('room', tone(8_000), 0)).toEqual([]);
    expect(seg.push('room', tone(8_000), 500)).toEqual([]);
    expect(seg.push('room', silence(8_000), 900)).toEqual([]);
    const done = seg.push('room', silence(8_000), 1_100);
    expect(done).toHaveLength(1);
    expect(done[0]!.channel).toBe('room');
    expect(done[0]!.startMs).toBe(0);
    expect(done[0]!.pcm.length).toBe(32_000);
  });

  it('splits long turns at maxTurnMs', () => {
    const seg = new TurnSegmenter({ mode: 'in-person', maxTurnMs: 2_000, minTurnMs: 200 });
    let emitted = 0;
    for (let t = 0; t < 4_500; t += 500) {
      emitted += seg.push('room', tone(8_000), t).length;
    }
    expect(emitted).toBeGreaterThanOrEqual(2);
  });

  it('gates `you` speaker echo when `others` is loud in online mode', () => {
    const onEchoDetected = vi.fn();
    const seg = new TurnSegmenter({ mode: 'online', hangoverMs: 300, minTurnMs: 200, onEchoDetected });
    seg.push('others', tone(8_000, 0.35), 0);
    seg.push('you', tone(8_000, 0.12), 100);
    seg.push('you', tone(8_000, 0.12), 300);
    expect(onEchoDetected).toHaveBeenCalledTimes(1);
    expect(seg.flush(800).filter((t) => t.channel === 'you')).toHaveLength(0);
  });
});

describe('isEchoDuplicate', () => {
  it('detects English and Arabic duplicate speaker bleed within the time window', () => {
    const recent = [{ atMs: 4_000, text: 'تمام نعتمد الميزانية قبل الخميس' }];
    expect(isEchoDuplicate('تمام نعتمد الميزانيه قبل الخميس', 4_500, recent)).toBe(true);
    expect(isEchoDuplicate('موافقين على خطة الإطلاق الأسبوع القادم', 4_500, recent)).toBe(false);
    expect(isEchoDuplicate('تمام نعتمد الميزانيه قبل الخميس', 20_000, recent)).toBe(false);
  });
});

describe('startMeetingHearing', () => {
  it('queues turns before worker finishes loading and drops echoed `you` segments', async () => {
    let sent: ToMeetingWorker[] = [];
    let workerRef: MeetingWorkerLike | null = null;
    const makeWorker = (): MeetingWorkerLike => {
      const w: MeetingWorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage(m) {
          sent.push(m);
          if (m.type === 'load') {
            setTimeout(() => w.onmessage?.({ data: { type: 'loaded' } as FromMeetingWorker } as MessageEvent<FromMeetingWorker>), 0);
          } else if (m.type === 'transcribeTurn') {
            const text = 'We approve the supplier quote today';
            setTimeout(() => w.onmessage?.({
              data: { type: 'segment', id: m.id, channel: m.channel, startMs: m.startMs, endMs: m.endMs, text, lang: 'en' },
            } as MessageEvent<FromMeetingWorker>), 0);
          }
        },
        terminate: vi.fn(),
      };
      workerRef = w;
      return w;
    };

    const segments: { channel: string; text: string }[] = [];
    const onEcho = vi.fn();
    let clock = 0;
    const hearing = startMeetingHearing({
      language: 'auto',
      mode: 'online',
      now: () => clock,
      makeWorker,
      onPartial: () => undefined,
      onSegment: (s) => segments.push(s),
      onEcho,
    });

    // Push others speech + silence, then identical you speech
    clock = 0; hearing.push('others', tone(16_000, 0.3));
    clock = 2_000; hearing.push('others', silence(16_000));
    clock = 2_500; hearing.push('you', tone(16_000, 0.3));
    await hearing.ready;
    await hearing.finish();

    expect(sent.some((m) => m.type === 'load' && m.language === 'auto')).toBe(true);
    expect(segments).toHaveLength(1);
    expect(segments[0]!.channel).toBe('others');
    expect(onEcho).toHaveBeenCalled();
    expect(workerRef!.terminate).toHaveBeenCalled();
  });
});
