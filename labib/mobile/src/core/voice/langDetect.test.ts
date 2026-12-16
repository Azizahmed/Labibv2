import { describe, expect, test, vi } from 'vitest';
import { OverlappedLangDetector, pickArabicOrEnglish } from './langDetect';

describe('pickArabicOrEnglish', () => {
  test('maps Arabic and English tags and falls back to UI language otherwise', () => {
    expect(pickArabicOrEnglish('ar', 'en')).toBe('ar');
    expect(pickArabicOrEnglish('AR-SA', 'en')).toBe('ar');
    expect(pickArabicOrEnglish('en', 'ar')).toBe('en');
    expect(pickArabicOrEnglish('en_US', 'ar')).toBe('en');
    expect(pickArabicOrEnglish('fr', 'ar')).toBe('ar');
    expect(pickArabicOrEnglish('', 'en')).toBe('en');
    expect(pickArabicOrEnglish(null, 'ar')).toBe('ar');
  });
});

describe('OverlappedLangDetector', () => {
  test('starts detection in background once 1.0s of speech accumulates and resolves immediately', async () => {
    let finish!: (v: string | null) => void;
    const detect = vi.fn<(pcm: Int16Array) => Promise<string | null>>(() => new Promise<string | null>((r) => { finish = r; }));
    const d = new OverlappedLangDetector({ fallback: () => 'en', detect });

    d.push(new Int16Array(10_000), 0.9);
    expect(detect).not.toHaveBeenCalled();

    // silence frame ignored
    d.push(new Int16Array(16_000), 0.1);
    expect(detect).not.toHaveBeenCalled();

    // crosses 16_000 threshold
    d.push(new Int16Array(10_000), 0.8);
    expect(detect).toHaveBeenCalledTimes(1);
    expect(detect.mock.calls[0]![0]).toHaveLength(16_000);

    const resolved = d.resolve(new Int16Array(40_000));
    finish('ar');
    expect(await resolved).toBe('ar');
    expect(detect).toHaveBeenCalledTimes(1);
  });

  test('falls back to UI language when detection exceeds timeoutMs', async () => {
    const detect = vi.fn<(pcm: Int16Array) => Promise<string | null>>(() => new Promise(() => {}));
    const d = new OverlappedLangDetector({ fallback: () => 'ar', detect, timeoutMs: 25 });

    const res = await d.resolve(new Int16Array(12_000));
    expect(res).toBe('ar');
    expect(detect).toHaveBeenCalledTimes(1);
  });

  test('falls back to sequential detection for short 0.6s-1.8s utterances and skips tiny clips', async () => {
    const detect = vi.fn(async () => 'en');
    const d = new OverlappedLangDetector({ fallback: () => 'ar', detect });

    // tiny clip (< 0.6s): immediate fallback, zero detect calls
    expect(await d.resolve(new Int16Array(4_000))).toBe('ar');
    expect(detect).not.toHaveBeenCalled();

    // medium clip (>= 0.6s): runs detect sequentially once
    expect(await d.resolve(new Int16Array(12_000))).toBe('en');
    expect(detect).toHaveBeenCalledTimes(1);
  });

  test('recovers cleanly on detector error and clears state on reset', async () => {
    const detect = vi.fn<(pcm: Int16Array) => Promise<string | null>>(async () => { throw new Error('boom'); });
    const d = new OverlappedLangDetector({ fallback: () => 'ar', detect });

    d.push(new Int16Array(30_000), null);
    expect(await d.resolve(new Int16Array(30_000))).toBe('ar');

    d.reset();
    detect.mockImplementation(async () => 'en');
    d.push(new Int16Array(30_000), 0.9);
    expect(await d.resolve(new Int16Array(30_000))).toBe('en');
  });
});
