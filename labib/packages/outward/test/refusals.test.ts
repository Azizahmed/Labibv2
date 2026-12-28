/**
 * The core's refusals in Arabic: the network hold's full pool and the cloud computer's agents at once reach a chat's
 * failure card and the phone's failed line as the core's English; in Arabic they read in Arabic, numbers kept whole.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en as MAIN_EN } from '../../../../packages/chat-core/src/i18n/upstream/main.en';
import { CORE_ERRORS, NET_GID_POOL, REFUSALS, refusalText, refusalWords } from '../src';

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

  it('says the cloud computer’s limit on agents at once and a paused computer', () => {
    const now = 'Your cloud computer is already running 3 agents at once. Wait for one to finish, or stop it, and try again.';
    const before = 'Your cloud computer is already running 3 bots at once. Wait for one to finish, or stop it, and try again.';
    expect(refusalText('cloudBotsCap', { n: 3 })).toBe(now);
    expect(refusalText('cloudBotsCap', { n: 3 })).not.toMatch(/bots?/i);
    for (const en of [now, before]) {
      expect(refusalWords(en, 'ar')).toBe('وصل عدد الوكلاء العاملين على الكمبيوتر السحابي إلى الحد الأقصى، وهو ⁨3⁩. انتظر حتى ينتهي أحدهم أو أوقفه، ثم أعد المحاولة.');
    }
    // a cloud computer from before still writes "bots": the English window says agents too
    expect(refusalWords(before, 'en')).toBe(now);
    expect(refusalWords(now, 'en')).toBe(now);
    expect(refusalWords('This Labib computer is paused', 'ar')).toBe('كمبيوتر لبيب هذا متوقّف مؤقتا.');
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

  it('says the core’s other refusals a person can meet in Arabic, what it put in kept whole', () => {
    expect(refusalWords('Bot name is required', 'ar')).toBe('اكتب اسما للوكيل.');
    expect(refusalWords('A group needs at least one bot', 'ar')).toBe('تحتاج المجموعة إلى وكيل واحد على الأقل.');
    expect(refusalWords('The speech model is not downloaded yet. Download it in Settings › Voice.', 'ar')).toBe('لم يُنزَّل نموذج الكلام بعد. نزّله من الإعدادات › الصوت.');
    expect(refusalWords('That provider isn\'t here any more.', 'ar')).toBe('هذا المزوّد لم يعد موجودا.');
    expect(refusalWords('Provider not found: my-llm', 'ar')).toBe('المزوّد غير موجود: \u2068my-llm\u2069');
    expect(refusalWords('Bot name is required', 'en')).toBe('Bot name is required');
    for (const [key, { en, ar }] of Object.entries(CORE_ERRORS)) {
      if (/\{/.test(en)) continue;
      expect(refusalWords(en, 'ar'), key).toBe(ar);
      expect(ar, key).toMatch(/[\u0600-\u06ff]/);
    }
  });

  it('has each of those as the core writes it', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) files.push(p);
      }
    };
    walk(join(ROOT, 'apps/desktop/src/main/core'));
    const source = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    // a line the core says with `t('main.…')` is written in chat-core's English, by its key
    const said = [...source.matchAll(/\bt\('(main\.[\w.]+)'/g)].map((m) => MAIN_EN[m[1] as keyof typeof MAIN_EN] ?? '');
    const core = [source, ...said].join('\n');
    for (const [key, { en }] of Object.entries(CORE_ERRORS)) {
      // a line with something put in: its words before the {param} are the core's
      const fixed = en.split(/\{\w+\}/)[0]!;
      expect(core.includes(fixed), `${key}: "${fixed}" in the core`).toBe(true);
    }
  });
});
