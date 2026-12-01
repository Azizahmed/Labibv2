import { describe, expect, test } from 'vitest';
import { createVoiceLog } from './voiceLog';

const at = () => new Date('2026-12-01T10:00:00.000Z');

describe('the voice call log', () => {
  test('a release build prints nothing and keeps nothing', () => {
    const printed: string[] = [];
    const v = createVoiceLog({ dev: false, print: (l) => printed.push(l), now: at });
    v.log('turn end', { ms: 900 });
    expect(printed).toEqual([]);
    expect(v.lines()).toEqual([]);
  });

  test('a development build prints timing and state', () => {
    const printed: string[] = [];
    const v = createVoiceLog({ dev: true, print: (l) => printed.push(l), now: at });
    v.log('turn end', { ms: 900, parts: 2 });
    expect(printed).toEqual(['[voice] 10:00:00.000 turn end {"ms":900,"parts":2}']);
  });

  test('words of the call never reach the log, even if a caller passes them', () => {
    const printed: string[] = [];
    const v = createVoiceLog({ dev: true, print: (l) => printed.push(l), now: at });
    v.log('heard', { ms: 400, text: 'my card number is 4000' });
    v.log('reading', { said: 'سأحجز لك موعدًا', heard: 'x', transcript: 'y', words: 'z' });
    expect(printed.join('\n')).not.toMatch(/card number|سأحجز|"heard"|"said"|transcript|words/);
    expect(printed).toEqual(['[voice] 10:00:00.000 heard {"ms":400}', '[voice] 10:00:00.000 reading']);
  });
});
