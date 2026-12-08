import { describe, expect, it } from 'vitest';
import { arabicForms, foldText, ftsQuery, indexForm, queryTerms } from '../src/normalize';

describe('folding Arabic', () => {
  it('drops tashkeel and tatweel, unifies alef, ta marbuta and alef maqsura, and makes digits Latin', () => {
    expect(foldText('مُوَظَّفٌ')).toBe('موظف');
    expect(foldText('الـمـيـزانـيـة')).toBe('الميزانيه');
    expect(foldText('أإآٱ')).toBe('اااا');
    expect(foldText('مستشفى')).toBe('مستشفي');
    expect(foldText('٢٠٢٥ و۱۲')).toBe('2025 و12');
    expect(foldText('ﺍﻟﻤﻴﺰﺍﻧﻴﺔ')).toBe('الميزانيه'); // presentation forms, as some PDFs hold them
    expect(foldText('\u202Bنص\u202C')).toBe('نص'); // bidi marks
  });
});

describe('Arabic word forms find each other', () => {
  const stem = (w: string) => arabicForms(foldText(w));
  it.each([
    ['الميزانية'], ['ميزانية'], ['للميزانية'], ['والميزانية'], ['بالميزانية'], ['فالميزانية'], ['كالميزانية'],
    ['بميزانية'], ['لميزانية'], ['وميزانية'], ['الميزانيات'], ['ميزانيتها'], ['وبالميزانية'], ['وللميزانية'],
  ])('%s shares a form with «الميزانية»', (w) => {
    expect(stem(w)).toContain('ميزان');
  });
  it('keeps short words and roots whole', () => {
    expect(stem('بلد')).toEqual(['بلد']);
    expect(stem('كتاب')).toContain('كتاب');
    expect(stem('بيان')).toContain('بيان');
    expect(stem('البيانات')).toEqual(['بيان']);
  });
  it('a first و that may be the word\'s own gives both forms: «وزارة» finds «الوزارة»', () => {
    expect(stem('وزارة')).toContain(stem('الوزارة')[0]);
  });
  it('plurals and endings: الموظفين، موظفون، الموظف', () => {
    expect(stem('الموظفين')).toEqual(['موظف']);
    expect(stem('موظفون')).toEqual(['موظف']);
    expect(stem('الإجازات')).toEqual(stem('إجازة'));
  });
});

describe('queries', () => {
  it('quotes every term so nothing in a query is FTS5 syntax', () => {
    expect(ftsQuery('budget OR "xy" NEAR(a)')).toBe('"budget" OR "or" OR "xy" OR "near"');
    expect(ftsQuery('---')).toBeNull();
  });
  it('folds the query the way the text is folded', () => {
    expect(queryTerms('للميزانية ٢٠٢٥')).toEqual(['ميزان', '2025']);
    expect(indexForm('الميزانية ٤٥٠٠٠٠٠ ريال')).toBe('ميزان 4500000 ريال');
  });
});

describe('numbers joined to Arabic words', () => {
  it('are two words («2025م», «4500000ريال»)', () => {
    expect(indexForm('عام 2025م مبلغ 4500000ريال')).toBe('عام 2025 م مبلغ 4500000 ريال');
  });
});
