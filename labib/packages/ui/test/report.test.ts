/** What a problem report says about the app: the plain facts and nothing about the person, and its words in both languages. */
import { describe, expect, it } from 'vitest';
import { CLOUD_REPORT_KINDS } from '@appubot/protocol';
import { appFacts } from '../src/support/report';
import { SUPPORT_AR, SUPPORT_EN } from '../src/support/strings';
import { dailyChoices } from '../src/notices/BrakeSetting';

describe('a problem report from the app', () => {
  it('says the versions, the language and the engines, in lines a person can read', () => {
    expect(appFacts({ version: '2027.101.1', system: 'Windows', web: false, language: 'ar', engines: [{ name: 'Claude Code', ready: true }, { name: 'Codex', ready: false }], agents: 3, paused: true }))
      .toBe('Labib 2027.101.1 (Windows)\nLanguage: ar\nAgents: 3, stopped\nEngines: Claude Code, Codex (not signed in)');
    expect(appFacts({ version: '1', system: 'Mac', web: true, language: 'en', cloud: { version: '2' }, engines: [], agents: 0, paused: false }))
      .toBe('Labib 1 (web)\nCloud computer: Labib 2\nLanguage: en\nAgents: 0\nEngines: none');
  });

  it('names every kind of report in both languages', () => {
    for (const k of CLOUD_REPORT_KINDS) {
      expect(SUPPORT_EN[`labib.report.kind.${k}`], k).toBeTruthy();
      expect(SUPPORT_AR[`labib.report.kind.${k}`], k).toMatch(/[؀-ۿ]/);
    }
  });

  it('offers the saved daily limit even when it is not a usual one', () => {
    expect(dailyChoices(50)).toEqual([0, 20, 50, 100, 200, 500]);
    expect(dailyChoices(75)).toEqual([0, 20, 50, 75, 100, 200, 500]);
  });
});
