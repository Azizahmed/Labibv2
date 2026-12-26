import { describe, expect, it } from 'vitest';
import { MALE_LIVE_VOICE, genderOfName, guessAgentGender, liveVoiceFor } from './voiceGender';

describe('voiceGender (feedback 2026-12-20 #8)', () => {
  it('reads men’s and women’s names', () => {
    for (const n of ['راكان', 'سند', 'لبيب', 'Ledger', 'حمزة', 'مصطفى', 'علاء', 'عبدالله', 'رضا', 'خليفة', 'براء', 'زكرياء']) expect(guessAgentGender({ name: n }), n).toBe('male');
    for (const n of ['سارة', 'فاطمه'.replace('ه', 'ة'), 'مريم', 'ليلى', 'هيفاء', 'رنا', 'نور', 'مشاعل', 'أثير', 'Ada', 'Sarah', 'العنود', 'Hessa', 'Lulwa', 'Waad', 'Mashael', 'Razan', 'Areej', 'Abeer', 'Lamia', 'Asma', 'Nada', 'Maha', 'Atheer', 'Latifa']) expect(guessAgentGender({ name: n }), n).toBe('female');
  });

  it('takes the first word and ignores marks', () => {
    expect(genderOfName('سارة المحاسبة')).toBe('female');
    expect(genderOfName('رَاكان')).toBe('male');
    expect(genderOfName('Ledger')).toBe(undefined);
    expect(genderOfName('')).toBe(undefined);
  });

  it('trusts instructions written to a woman over the name', () => {
    expect(guessAgentGender({ name: 'Ledger', instructions: '## من أنتِ\nأنتِ تجعلين كل قطعة تقرأ بسلاسة.' })).toBe('female');
    expect(guessAgentGender({ name: 'راكان', instructions: '## من أنت\nأنت محاسب الفريق.' })).toBe('male');
  });

  it('gives a man’s agent Varo and a woman’s the server’s own voice', () => {
    expect(liveVoiceFor({ name: 'سند' })).toBe(MALE_LIVE_VOICE);
    expect(MALE_LIVE_VOICE).toBe('Varo');
    expect(liveVoiceFor({ name: 'سارة' })).toBeUndefined();
  });
});
