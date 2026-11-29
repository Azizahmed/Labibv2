import { describe, expect, it } from 'vitest';
import { NABRA_MAX_PHONEMES, nabraInput, nabraPhonemes, phonemePieces } from './nabraText';

describe('nabraInput', () => {
  it('gives espeak-ng Latin punctuation, no tatweel, no citation marks', () => {
    expect(nabraInput('هلا، كيف الحال؟ تمام؛  بس')).toBe('هلا, كيف الحال? تمام; بس');
    expect(nabraInput('جميـــل [12] جداً')).toBe('جميل جداً');
  });
});

describe('nabraPhonemes', () => {
  it('makes espeak’s phonemes the symbols Nabra was trained on', () => {
    // its ج, mid-word syllable dots, dental and pharyngealization marks; a sentence's end dot stays
    expect(nabraPhonemes(['mˈudʒallˌad ʔat̪ˈa.qs', 'ʔarrˈiːaːdˤ [x].'])).toBe('mˈuʤallˌad ʔatˈaqs ʔarrˈiːaːd x.');
    expect(nabraPhonemes(['tʃml'])).toBe('tʃml');
    expect(nabraPhonemes([])).toBe('');
  });
});

describe('phonemePieces', () => {
  it('keeps short text whole and cuts long text after punctuation, else at a space, each within a pass', () => {
    expect(phonemePieces('ʔhlˈaː, kˈajfa')).toEqual(['ʔhlˈaː, kˈajfa']);
    const long = `${'ʔa '.repeat(50)}tˈamm, ${'bˈa '.repeat(60)}`;
    const pieces = phonemePieces(long);
    expect(pieces[0]!.endsWith('tˈamm,')).toBe(true);
    for (const p of pieces) expect(Array.from(p).length).toBeLessThanOrEqual(NABRA_MAX_PHONEMES);
    expect(pieces.join(' ').replace(/\s+/g, ' ')).toBe(long.trim().replace(/\s+/g, ' '));
    expect(phonemePieces('x'.repeat(600)).map((p) => p.length)).toEqual([250, 250, 100]);
  });
});
