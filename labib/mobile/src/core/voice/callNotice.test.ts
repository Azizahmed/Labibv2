import { describe, expect, test } from 'vitest';
import { callNotices, callWaiting, type CallNoticeInput } from './callNotice';

const base: CallNoticeInput = { error: null, phase: 'listening', where: { hear: 'phone', speak: 'phone' }, downloading: false, percent: '18%' };
const through = { hear: 'computer', speak: 'computer', why: 'not-downloaded' };

describe('what the call screen says above its canvas', () => {
  test('a call that simply runs says nothing', () => {
    expect(callNotices(base)).toEqual([]);
    // the person chose the computer: nothing to say about it
    expect(callNotices({ ...base, where: { hear: 'computer', speak: 'computer', why: 'chosen' } })).toEqual([]);
  });

  test('through the computer while the phone’s voice downloads: the progress is a line of its own, not a button', () => {
    // the owner's call: a phone that just got the app, the computer hearing for it, the table built but out of sight
    const [n, ...rest] = callNotices({ ...base, where: through, downloading: true });
    expect(rest).toEqual([]);
    expect(n).toEqual({ key: 'away', words: { key: 'voice.fallback.downloading', params: { percent: '18%' } }, tone: 'muted', progress: true, actions: [] });
  });

  test('through the computer, nothing downloading: a button to download them', () => {
    expect(callNotices({ ...base, where: through })).toEqual([
      { key: 'away', words: { key: 'voice.fallback' }, tone: 'muted', progress: false, actions: ['download-them'] },
    ]);
  });

  test('waiting for the download is not a failure: its progress, no Try again', () => {
    const input = { ...base, error: 'not-ready', phase: 'error', downloading: true };
    expect(callWaiting(input)).toBe(true);
    expect(callNotices(input)).toEqual([
      { key: 'error', words: { key: 'voice.err.waiting', params: { percent: '18%' } }, tone: 'muted', progress: true, actions: [] },
    ]);
  });

  test('a failure says what, with what can be done', () => {
    expect(callNotices({ ...base, error: 'not-ready', phase: 'error' })[0]).toMatchObject({ words: { key: 'voice.err.not-ready' }, tone: 'danger', progress: false, actions: ['download', 'retry'] });
    expect(callNotices({ ...base, error: 'mic-blocked', phase: 'error' })[0]).toMatchObject({ words: { key: 'voice.err.mic-blocked' }, actions: ['open-settings', 'retry'] });
    expect(callNotices({ ...base, error: 'speak' })[0]).toMatchObject({ words: { key: 'voice.err.speak' }, actions: [] });
    expect(callNotices({ ...base, error: 'boom', phase: 'error' })[0]).toMatchObject({ words: { key: 'voice.err.generic' }, actions: ['retry'] });
  });
});
