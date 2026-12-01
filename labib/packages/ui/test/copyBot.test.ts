import { describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import type { Workspace } from '@appubot/protocol';
import {
  ALWAYS_GOES, COPY_DEFAULTS, OPTIONAL_PARTS, STAYS, computerDestinations, copyImport, copyInclude, copyToWorkspaceParams,
  destinationId, destinationLabel, markPaint, staysFor, workspaceDestinations, workspaceName,
} from '../src/copyBot';
import { MARK_COLOURS } from '@labib/workspaces/marks';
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

describe('Copy to…: another workspace on this computer (6B)', () => {
  const ws = (over: Partial<Workspace>): Workspace => ({ id: 'wstudio123', name: 'Studio', kind: 'local', mark: { colour: 4, pattern: 7 }, state: 'active', current: false, createdAt: 1, muted: false, ...over });
  const items: Workspace[] = [
    ws({ id: 'personal', name: 'Personal', mark: { colour: 0, pattern: 0 }, current: true }),
    ws({}),
    ws({ id: 'wold000000', name: 'Old', mark: { colour: 1, pattern: 1 }, state: 'archived', archivedAt: 2 }),
    ws({ id: 'wteam00000', name: 'Finance', kind: 'team', mark: { colour: 2, pattern: 2 } }),
  ];

  it('offers the other local workspaces that are open for use, each with its mark: not this one, an archived one or a team', () => {
    const d = workspaceDestinations(items);
    expect(d).toEqual([{ kind: 'workspace', workspace: { id: 'wstudio123', name: 'Studio', mark: { colour: 4, pattern: 7 } } }]);
    expect(d.map(destinationId)).toEqual(['workspace:wstudio123']);
    expect(workspaceDestinations(null)).toEqual([]);
    // from Studio, Personal is offered, in the window's words
    const fromStudio = workspaceDestinations(items.map((i) => ({ ...i, current: i.id === 'wstudio123' })));
    expect(fromStudio.map((x) => x.workspace.id)).toEqual(['personal']);
    const tt = (key: string) => key;
    expect(workspaceName(fromStudio[0]!.workspace, tt)).toBe('labib.workspaces.personal');
    expect(destinationLabel(d[0]!, tt)).toEqual({ label: 'Studio', hint: 'labib.copyBot.ws.hint' });
  });

  it('on this computer the agents’ sign-ins follow; the Vault, apps and Telegram stay', () => {
    expect(staysFor(workspaceDestinations(items)[0])).toEqual(['vault', 'apps', 'telegram']);
    expect(staysFor({ kind: 'computer', key: 'cloud' })).toEqual(STAYS);
    expect(staysFor(undefined)).toEqual(STAYS);
  });

  it('asks the core with the same parts and naming as a copy to a computer', () => {
    const tt = (key: string, p?: Record<string, string | number>) => `${key}:${p?.name ?? ''}`;
    expect(copyToWorkspaceParams(COPY_DEFAULTS, { id: 'bot_1', name: 'Ada' }, 'wstudio123', tt)).toEqual({
      botId: 'bot_1', workspaceId: 'wstudio123', include: { memory: true, skills: true, files: true, routines: false, chats: false }, removeAfter: false, nameIfTaken: 'labib.copyBot.nameIfTaken:Ada',
    });
    expect(copyToWorkspaceParams({ ...COPY_DEFAULTS, removeAfter: true, chats: true }, { id: 'bot_1', name: 'Ada' }, 'personal', tt)).toMatchObject({ removeAfter: true, include: { chats: true } });
  });

  it('draws the marks from the one source every screen uses (@labib/workspaces/marks)', () => {
    expect(new Set(Array.from({ length: 12 }, (_, p) => markPaint({ colour: 0, pattern: p }).dots.join())).size).toBe(12);
    expect(new Set(Array.from({ length: 12 }, (_, c) => markPaint({ colour: c, pattern: 0 }).fill)).size).toBe(12);
    expect(markPaint({ colour: 0, pattern: 0 })).toEqual({ fill: MARK_COLOURS[0]!.fill, ink: MARK_COLOURS[0]!.ink, dots: [false, true, false, true, false, true, false, true, false] });
  });

  it('says where it went in both languages', () => {
    for (const k of ['ws.personal', 'ws.hint', 'ws.doneTitle', 'ws.doneMoveTitle', 'ws.done', 'ws.doneMove', 'ws.open', 'ws.switching', 'ws.switchAnyway', 'ws.busy']) {
      expect(COPY_BOT_EN[`labib.copyBot.${k}`], k).toBeTruthy();
      expect(COPY_BOT_AR[`labib.copyBot.${k}`], k).toBeTruthy();
    }
    expect(COPY_BOT_EN['labib.copyBot.ws.done']).toBe('Copied to {workspace}. It’s there when you open it.');
  });
});
