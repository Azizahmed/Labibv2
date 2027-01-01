import { describe, expect, it } from 'vitest';
import { cronToSpec, specToCron } from './schedule';
import { cronToHuman } from './format';
import { setLocale } from './i18n';

describe('routine schedules', () => {
  it('reads cron back into what the editor picks, and writes it again unchanged', () => {
    for (const cron of ['15 * * * *', '0 9 * * *', '30 8 * * 0-4', '30 8 * * 1-5', '0 18 * * 1,3,5', '0 7 1 * *']) expect(specToCron(cronToSpec(cron))).toBe(cron);
    // weekdays are Sunday to Thursday; a Monday to Friday routine stays Monday to Friday
    expect(cronToSpec('0 9 * * 0-4')).toEqual({ kind: 'weekdays', hour: 9, minute: 0 });
    expect(cronToSpec('0 9 * * 1-5')).toEqual({ kind: 'days', days: [1, 2, 3, 4, 5], hour: 9, minute: 0 });
    expect(cronToSpec('0 18 * * MON,WED,FRI')).toEqual({ kind: 'days', days: [1, 3, 5], hour: 18, minute: 0 });
    expect(cronToSpec('*/15 9-17 * * *')).toEqual({ kind: 'custom', cron: '*/15 9-17 * * *' });
  });
  it('says a list of days in words', () => {
    expect(cronToHuman('0 18 * * 1,3,5')).toMatch(/^Mon, Wed and Fri at /);
    for (const d of ['0-4', '0,1,2,3,4', 'SUN-THU']) expect(cronToHuman(`0 9 * * ${d}`)).toMatch(/^Sunday to Thursday at /);
    for (const d of ['1-5', '1,2,3,4,5', 'MON-FRI']) expect(cronToHuman(`0 9 * * ${d}`)).toMatch(/^Monday to Friday at /);
    expect(cronToHuman('0 9 * * 5,6')).toMatch(/^Fri and Sat at /);
  });
  it('keeps an English sentence’s time in English while the window is in Arabic', () => {
    setLocale('ar');
    try { expect(cronToHuman('0 9 * * 0')).toMatch(/^Every Sunday at 9:00\sAM$/); } finally { setLocale('en', false); }
  });
});
