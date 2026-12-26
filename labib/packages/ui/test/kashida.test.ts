import { describe, expect, it } from 'vitest';
import { heading, kashida } from '../src/kashida';

describe('the kashida of a display heading', () => {
  it('stretches the last word once, at its last joint', () => {
    expect(kashida('اللغة')).toBe('اللغــة');
    expect(kashida('الوكلاء')).toBe('الوكــلاء');
    expect(kashida('الإشعارات')).toBe('الإشعــارات');
    expect(kashida('بدء التشغيل')).toBe('بدء التشغيــل');
    expect(kashida('الطاقة')).toBe('الطاقــة');
  });

  it('never splits lam-alef, nor stretches the article', () => {
    expect(kashida('الا')).toBe('الا');
    expect(kashida('الدار')).toBe('الدار');
  });

  it('goes to the word before when the last has no joint for it', () => {
    expect(kashida('الحساب والإدارة')).toBe('الحســاب والإدارة');
    expect(kashida('مقترحة لك')).toBe('مقترحــة لك');
    expect(kashida('عام')).toBe('عــام');
    expect(kashida('ديسمبر 2026')).toBe('ديسمبــر 2026');
  });

  it('gives a heading its plain words to read out', () => {
    expect(heading('مهامي')).toEqual({ 'aria-label': 'مهامي', children: 'مهامــي' });
    expect(heading('Tasks')).toEqual({ children: 'Tasks' });
  });

  it('goes after the marks a letter carries', () => {
    expect(kashida('محدَّث')).toBe('محــدَّث');
    expect(kashida('قُل')).toBe('قُــل');
  });

  it('leaves English, and what is already stretched, as it is', () => {
    expect(kashida('Language')).toBe('Language');
    expect(kashida('اللغـة')).toBe('اللغـة');
    expect(kashida('تطبيقات Mac')).toBe('تطبيقــات Mac');
  });
});
