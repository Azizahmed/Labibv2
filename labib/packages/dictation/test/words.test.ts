import { describe, expect, it } from 'vitest';
import { finalText, Heard, joinWords, placeAtEnd, placeNext, type EngineWord } from '../src/words';

const w = (s: string): EngineWord[] => s.split(' ').map((text, i) => ({ text, start: i, end: i + 1 }));

describe('what was heard', () => {
  it('shows words that may still change, and keeps the final ones', () => {
    const h = new Heard();
    expect(h.take([{ type: 'partial', open: [], tail: w('رتب لي') }])).toBe(true);
    expect(h.text).toBe('رتب لي');
    h.take([{ type: 'partial', open: w('رتب لي اجتماع'), tail: w('مع') }]);
    expect(h.text).toBe('رتب لي اجتماع مع');
    h.take([{ type: 'commit', words: w('رتب لي اجتماعا مع خالد.') }]);
    h.take([{ type: 'partial', open: [], tail: w('وأرسل') }]);
    expect(h.text).toBe('رتب لي اجتماعا مع خالد. وأرسل');
  });
  it('says nothing changed for events without words', () => {
    const h = new Heard();
    expect(h.take([{ type: 'eou', at: 1, p: 0.9 }])).toBe(false);
    expect(h.take([])).toBe(false);
  });
  it('writes a joined word without a space', () => {
    expect(joinWords([{ text: 'a', start: 0, end: 1 }, { text: 'b', start: 1, end: 2, join: true }])).toBe('ab');
  });
});

describe('the text kept at the end', () => {
  it('is the second reading, which brings back a lost first word', () => {
    expect(finalText('went home. Call Khalid', 'I went home. Please call Khalid.')).toBe('I went home. Please call Khalid.');
  });
  it('is the live one when the second reading lost words, or there is none', () => {
    const live = 'one two three four five six seven eight nine ten';
    expect(finalText(live, 'one two three')).toBe(live);
    expect(finalText(live, null)).toBe(live);
    expect(finalText(live, '  ')).toBe(live);
  });
});

describe('the dictated part of the draft', () => {
  const say = (draft: string, ...texts: string[]) => texts.reduce((p, t) => placeNext(p, p.draft, t)!, placeAtEnd(draft));
  it('goes at the end, after a space when needed, and is replaced as it changes', () => {
    expect(say('', 'مرحبا', 'مرحبا يا خالد').draft).toBe('مرحبا يا خالد');
    expect(say('Hello', 'wor', 'world').draft).toBe('Hello world');
    expect(say('Hello\n', 'world').draft).toBe('Hello\nworld');
  });
  it('comes out whole when it is thrown away', () => {
    expect(say('Hello', 'world', '').draft).toBe('Hello');
    expect(say('', 'world', '').draft).toBe('');
  });
  it('keeps what was put in the box meanwhile', () => {
    const p = say('Hello', 'wor');
    expect(placeNext(p, 'Hello wor @Hadi', 'world')!.draft).toBe('Hello world @Hadi');
    expect(placeNext(p, 'Oh. Hello wor', 'world')!.draft).toBe('Oh. Hello world');
    expect(placeNext(placeAtEnd('Hello'), 'Hello you', 'world')!.draft).toBe('Hello you world');
  });
  it('writes over nothing when its words are gone', () => {
    expect(placeNext(say('Hello', 'world'), 'something else', 'worlds')).toBeNull();
  });
});
