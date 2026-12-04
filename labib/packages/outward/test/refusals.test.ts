/**
 * The core's refusals in Arabic: the network hold's full pool and the cloud computer's bots at once reach a chat's
 * failure card and the phone's failed line as the core's English; in Arabic they read in Arabic, numbers kept whole.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NET_GID_POOL, REFUSALS, refusalText, refusalWords } from '../src';

const ROOT = join(__dirname, '../../../..');

describe('refusalWords', () => {
  it('says the full network-hold pool in Arabic, its number isolated', () => {
    const en = refusalText('netPoolFull', { n: NET_GID_POOL });
    expect(en).toBe(`Your cloud computer has ${NET_GID_POOL} agent sessions with programs still running. Stop a bot’s background work, or wait for it to finish, and try again.`);
    const ar = refusalWords(en, 'ar');
    expect(ar).toContain('بلغ كمبيوترك السحابي حدّه من جلسات الوكلاء');
    expect(ar).toContain(`⁨${NET_GID_POOL}⁩`);
    expect(ar).not.toMatch(/[A-Za-z]/);
  });

  it('reads the core’s words with a straight apostrophe too, and keeps English as it came', () => {
    const straight = `Your cloud computer has 64 agent sessions with programs still running. Stop a bot's background work, or wait for it to finish, and try again.`;
    expect(refusalWords(straight, 'ar')).toContain('⁨64⁩');
    expect(refusalWords(straight, 'en')).toBe(straight);
  });

  it('says the cloud computer’s limit on bots at once and a paused computer', () => {
    expect(refusalWords('Your cloud computer is already running 3 bots at once. Wait for one to finish, or stop it, and try again.', 'ar'))
      .toBe('يشغّل كمبيوترك السحابي الآن أقصى ما يتّسع له من الوكلاء معًا، وهو ⁨3⁩. انتظر حتى ينتهي أحدها أو أوقفه، ثم حاول مجددًا.');
    expect(refusalWords('This Labib computer is paused', 'ar')).toBe('كمبيوتر لبيب هذا متوقّف مؤقتًا.');
  });

  it('leaves an agent’s own words alone', () => {
    expect(refusalWords('Rate limit reached for claude-sonnet', 'ar')).toBe('Rate limit reached for claude-sonnet');
  });

  it('has the same words the core writes', () => {
    const chat = readFileSync(join(ROOT, 'apps/desktop/src/main/core/services/chat.ts'), 'utf8');
    expect(chat).toContain(REFUSALS.cloudBotsCap.en.replace('{n}', '${cap}'));
    expect(chat).toContain(`'${REFUSALS.computerPaused.en}'`);
    const hold = readFileSync(join(ROOT, 'apps/headless/src/netHold.ts'), 'utf8');
    expect(hold).toMatch(/refusalText\('netPoolFull'/);
  });
});
