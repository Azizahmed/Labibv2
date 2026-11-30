import { describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import {
  ALWAYS_GOES, COPY_DEFAULTS, OPTIONAL_PARTS, STAYS, computerDestinations, copyImport, copyInclude, destinationId, destinationLabel,
} from '../src/copyBot';
import { COPY_BOT_AR, COPY_BOT_EN } from '../src/copyBot/strings';
import { installTranslations } from '../src/i18n';

describe('Copy to…: what goes', () => {
  it('copies the setup, face, memory, skills and files; routines, chats and removing it here are off', () => {
    expect(COPY_DEFAULTS).toEqual({ routines: false, chats: false, removeAfter: false });
    expect(ALWAYS_GOES).toEqual(['setup', 'face', 'memory', 'skills', 'files']);
    expect(OPTIONAL_PARTS).toEqual(['routines', 'chats']);
    expect(copyInclude(COPY_DEFAULTS)).toEqual({ memory: true, skills: true, files: true, routines: false, chats: false });
    expect(copyInclude({ ...COPY_DEFAULTS, routines: true, chats: true })).toMatchObject({ routines: true, chats: true });
  });

  it('lists what never travels: sign-ins, Vault keys, connected apps and Telegram', () => {
    expect(STAYS).toEqual(['signIns', 'vault', 'apps', 'telegram']);
    for (const k of [...STAYS.map((s) => `stays.${s}`), ...ALWAYS_GOES.map((p) => `part.${p}`), ...OPTIONAL_PARTS.map((p) => `part.${p}`)]) {
      expect(COPY_BOT_EN[`labib.copyBot.${k}`], k).toBeTruthy();
      expect(COPY_BOT_AR[`labib.copyBot.${k}`], k).toBeTruthy();
    }
  });

  it('a copy’s routines arrive off; removing it after copying is a move, and they arrive on', () => {
    const tt = (key: string, p?: Record<string, string | number>) => `${key}:${p?.name ?? ''}`;
    expect(copyImport(COPY_DEFAULTS, 'Ada', tt)).toEqual({ routines: false, nameIfTaken: 'labib.copyBot.nameIfTaken:Ada' });
    expect(copyImport({ ...COPY_DEFAULTS, removeAfter: true }, 'Ada', tt)).toEqual({ nameIfTaken: 'labib.copyBot.nameIfTaken:Ada' });
  });

  it('names a copy “(copy)” in English and “(نسخة)” in Arabic', async () => {
    installTranslations();
    setLocale('en');
    expect(copyImport(COPY_DEFAULTS, 'Rasikh', t).nameIfTaken).toBe('Rasikh (copy)');
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(copyImport(COPY_DEFAULTS, 'راسخ', t).nameIfTaken).toBe('راسخ (نسخة)');
    setLocale('en');
  });
});

describe('Copy to…: where it goes', () => {
  const teams = [{ team: { id: 'tm_1', name: 'Finance' } }];

  it('turns the Move dialog’s computers into typed destinations, with the team’s name', () => {
    const d = computerDestinations([{ key: 'cloud' }, { key: 'cloud:tm_1', team: 'tm_1' }], teams);
    expect(d).toEqual([
      { kind: 'computer', key: 'cloud' },
      { kind: 'computer', key: 'cloud:tm_1', team: { id: 'tm_1', name: 'Finance' } },
    ]);
    expect(d.map(destinationId)).toEqual(['computer:cloud', 'computer:cloud:tm_1']);
    expect(computerDestinations([], null)).toEqual([]);
  });

  it('labels Labib Cloud and a team’s cloud computer', () => {
    const tt = (key: string, p?: Record<string, string | number>) => (p?.team ? `${key}(${p.team})` : key);
    expect(destinationLabel({ kind: 'computer', key: 'cloud' }, tt)).toEqual({ label: 'labib.copyBot.dest.cloud', hint: 'labib.copyBot.dest.cloudHint' });
    expect(destinationLabel({ kind: 'computer', key: 'cloud:tm_1', team: { id: 'tm_1', name: 'Finance' } }, tt).label).toBe('labib.copyBot.dest.team(Finance)');
    expect(destinationLabel({ kind: 'computer', key: 'local' }, tt).label).toBe('labib.copyBot.dest.local');
  });
});
