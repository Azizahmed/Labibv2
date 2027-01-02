/**
 * The last of the English the window showed in Arabic: a tool call's sentence and its run's summary, a goal's bar, the
 * agent update notice and the settings search titles are said in Arabic (English kept exactly as the core says it),
 * and the screens' sources are read so a literal that comes back fails.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Goal } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { agentUpdateWords, goalStatusWords, groupSummaryWords, navTitleWords, sentenceTextWords, sentenceWords, workSummaryWords } from '../src/appWords';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterEach(() => { setLocale('ar'); });

const RENDERER = join(__dirname, '../../../../apps/desktop/src/renderer/src');
const read = (f: string): string => readFileSync(join(RENDERER, f), 'utf8');
const ISO = (s: string) => `⁨${s}⁩`;
const ARABIC = /[؀-ۿ]/;

describe('a tool call in Arabic', () => {
  it('says its verb, and keeps a command or path whole', () => {
    expect(sentenceWords({ verb: 'Ran', object: 'npm test' }, 'ar')).toEqual({ verb: 'شغّل', object: 'npm test' });
    expect(sentenceTextWords({ verb: 'Ran', object: 'npm test' }, 'ar')).toBe(`شغّل ${ISO('npm test')}`);
    expect(sentenceTextWords({ verb: 'Read', object: 'a file' }, 'ar')).toBe('قرأ ملفا');
    expect(sentenceWords({ verb: 'Ran', object: 'npm test' }, 'en')).toEqual({ verb: 'Ran', object: 'npm test' });
    expect(sentenceWords({ verb: 'Juggled', object: 'x' }, 'ar')).toEqual({ verb: 'Juggled', object: 'x' });
  });

  it('says a run of work clause by clause', () => {
    const line = workSummaryWords('Read 2 files · Ran a command · Edited report.md', 'ar');
    expect(line.split(' · ')).toHaveLength(3);
    expect(line).not.toMatch(/Read|Ran|Edited|files|command/);
    expect(line).toContain(ISO('report.md'));
    expect(workSummaryWords('Read 2 files', 'en')).toBe('Read 2 files');
  });

  it('says a settled group, or keeps a line it cannot read', () => {
    const line = groupSummaryWords('Read 2 files, ran 3 commands, 1 other action', 'ar');
    expect(line).toMatch(ARABIC);
    expect(line).not.toMatch(/[A-Za-z]/);
    expect(groupSummaryWords('Juggled 3 balls', 'ar')).toBe('Juggled 3 balls');
  });
});

describe('a goal, the agent update and the search titles in Arabic', () => {
  const goal = { id: 'g', objective: 'x', status: 'active', startedAt: 0, updatedAt: 0, turns: 2, maxTurns: 20 } as unknown as Goal;

  it('a goal’s line', () => {
    setLocale('ar');
    // which turn it is on, and no time at work
    expect(goalStatusWords(goal)).toBe('الدورة 3 من 20');
    expect(goalStatusWords({ ...goal, status: 'paused' } as Goal)).not.toMatch(/Paused|turns/);
    expect(goalStatusWords({ ...goal, status: 'done', updatedAt: 60_000 } as Goal)).not.toMatch(/Done|turns|·/);
    setLocale('en');
    expect(goalStatusWords(goal)).toBe('Turn 3 of 20');
    expect(goalStatusWords({ ...goal, status: 'done', updatedAt: 60_000 } as Goal)).toBe('Done in 2 turns');
    setLocale('ar');
  });

  it('the agent update notice', () => {
    const offer = { id: 'claude-code', name: 'Claude Code', from: '1.0.0', to: '1.1.0' };
    for (const stage of ['offer', 'updating', 'done', 'failed'] as const) {
      const { title, body } = agentUpdateWords(offer as never, stage, 'boom', 'ar');
      expect(title, stage).toMatch(ARABIC);
      expect(title + body, stage).not.toMatch(/\b(Update|Updating|updated|couldn)\b/);
    }
    expect(agentUpdateWords(offer as never, 'offer', undefined, 'en').title).toMatch(/Claude Code/);
  });

  it('a settings search title', () => {
    expect(navTitleWords('Your computers', 'ar')).toMatch(ARABIC);
    expect(navTitleWords('Your computers', 'en')).toBe('Your computers');
    expect(navTitleWords('Something new', 'ar')).toBe('Something new');
  });
});

describe('the screens say them by their keys', () => {
  const NO_LITERAL: [string, RegExp[]][] = [
    ['features/chat/MediaParts.tsx', [/>\s*Reveal\s*</, />\s*Open\s*</, /'Download'/]],
    ['features/chat/GoalBar.tsx', [/>\s*Pause\s*</, />\s*Resume\s*</, /'Dismiss'/]],
    ['features/providers/agentUpdates.ts', [/label: 'Update'/, /label: 'Not now'/, /'Try again'/]],
    ['features/settings/sections/Transfer.tsx', [/>\s*Bring over\s*</, /'Transfer'/]],
    ['features/skills/TeachDialog.tsx', [/>\s*Teach a task\s*</, /'Cancel'/]],
    ['components/layout/QuickSwitcher.tsx', [/placeholder="Search/, /'In messages'/]],
    ['features/chat/UserMessage.tsx', [/\/>Not sent/, />Try again</, /will read this when it finishes/]],
    ['features/chat/ThreadSearch.tsx', [/placeholder="Find in chat"/, /'None'/]],
    ['features/chat/ContextRing.tsx', [/>Context</, /^\s+Compact now$/m, /tokens<\/p>/]],
    ['features/chat/ChangesCard.tsx', [/>Edited \{files/, />and \{files/]],
    ['components/layout/Sidebar.tsx', [/working…`/, /Show \{Math/]],
    ['components/layout/ModalHost.tsx', [/"Quit Labib\?"/, />Quit</]],
    ['components/layout/Connection.tsx', [/'Disconnected from Labib'/, />Relaunch</]],
    ['components/layout/UpdateRequired.tsx', [/>Update required</, /'Check again'/]],
  ];
  for (const [file, literals] of NO_LITERAL) {
    it(file, () => {
      const src = read(file);
      for (const re of literals) expect(src, `${file} ${re}`).not.toMatch(re);
      expect(src).toMatch(/\b(t|say)\('labib\.app\./);
    });
  }

  it('a sideways arrow turns over in right to left, and the button’s nudge goes the logical way', () => {
    expect(read('components/ui/Icon.tsx')).toMatch(/rtl:-scale-x-100/);
    expect(read('components/ui/Button.tsx')).toMatch(/rtl:group-hover\/btn:-translate-x-0\.5/);
    for (const f of ['features/chat/Disclosure.tsx', 'features/chat/WorkTrail.tsx']) expect(read(f), f).toMatch(/rotate-90 rtl:-rotate-90/);
  });
});
