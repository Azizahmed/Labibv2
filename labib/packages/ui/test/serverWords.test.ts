/**
 * What the backend says itself, in Arabic: a cloud computer's progress and failure lines and the refusals behind an
 * error notice. The backend's own source is read here, so a line or a refusal it adds fails until it has Arabic, and
 * English keeps the backend's exact words.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { CloudErrorCode } from '@appubot/protocol';
import { AR, installTranslations } from '../src/i18n';
import { errorWords, limitsLineWords, repairLineWords, serverLineWords } from '../src/serverWords';
import { limitsMessageWords, limitsStatusWords } from '../src/accountPages';
import { SERVER_WORDS_AR, SERVER_WORDS_EN } from '../src/serverWords/strings';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });

const SERVER = join(__dirname, '../../../server/src');
/** Arabic throughout, but the support address a line names */
const arabic = (s: string): boolean => /[؀-ۿ]/.test(s) && !/[A-Za-z]{3,}/.test(s.replace(/support@labib\.bot/g, ''));

describe('the backend’s own words in Arabic', () => {
  it('say every progress and failure line the backend writes into a cloud computer', () => {
    const src = readFileSync(join(SERVER, 'services/computers.ts'), 'utf8');
    const lines = [...new Set([...src.matchAll(/\b(?:progress|message): '([^']+)'/g)].map((m) => m[1]!))];
    expect(lines).toContain('Creating your computer');
    // a size that didn't happen: said with what to do
    expect(lines.filter((l) => l.includes('support@labib.bot'))).toHaveLength(2);
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) {
      expect(serverLineWords(line, 'fallback', 'en'), line).toBe(line);
      const ar = serverLineWords(line, 'fallback', 'ar');
      expect(ar, `Arabic for "${line}"`).not.toBe('fallback');
      expect(arabic(ar), ar).toBe(true);
    }
    // what a computer says while it is moved to another server, as its state and as the refusal of anything asked of it
    const moving = /MOVING_LINE = '([^']+)'/.exec(readFileSync(join(SERVER, 'services/moves.ts'), 'utf8'))![1]!;
    expect(arabic(serverLineWords(moving, 'fallback', 'ar'))).toBe(true);
    expect(errorWords('not_ready', moving, 'ar')).toBe(serverLineWords(moving, 'fallback', 'ar'));
    expect(errorWords('not_ready', moving, 'en')).toBe(moving);
    // and while it is brought back after its server was lost
    const restoring = /RESTORING_LINE = '([^']+)'/.exec(readFileSync(join(SERVER, 'services/moves.ts'), 'utf8'))![1]!;
    expect(arabic(serverLineWords(restoring, 'fallback', 'ar'))).toBe(true);
    expect(errorWords('not_ready', restoring, 'en')).toBe(restoring);
    // with the ellipsis the window adds, and one it doesn't know yet: the phase's own Arabic line, never English
    expect(serverLineWords('Starting Labib…', 'x', 'ar')).toBe('يجري تشغيل لبيب عليه');
    expect(serverLineWords('Copying your files', 'يجري الإعداد', 'ar')).toBe('يجري الإعداد');
  });

  it('say what a repair left to say, as the backend wrote it into its database, old rows too', () => {
    const src = readFileSync(join(SERVER, 'services/computers.ts'), 'utf8');
    // every line of `repair` and `runRepair` with something put in it, the reason a real one with brackets, dots and a line break
    const lines = [...src.matchAll(/(?:notes\.push\(|message: )`([^`]+)`/g)].map((m) => m[1]!.replace(/\$\{this\.ctx\.config[^}]*\}/, '14').replace(/\$\{.*?\}(?=\)|\.)/, 'CranL answered 502 (bad gateway).\nTry x'));
    expect(lines).toHaveLength(5);
    for (const line of lines) {
      expect(line).not.toContain('${');
      expect(repairLineWords(line, 'en')).toBe(line);
      const ar = repairLineWords(line, 'ar')!;
      expect(ar, `Arabic for "${line}"`).toBeDefined();
      expect(arabic(ar), ar).toBe(true);
      expect(ar).not.toMatch(/[\u064b-\u064d\u0660-\u0669\u2013\u2014]/);
    }
    expect(repairLineWords('Something else', 'ar')).toBeUndefined();
    // and why one couldn't start, or the cloud's copy couldn't be deleted
    const refused = [...src.matchAll(/E\.conflict\('([^']+)'\)/g)].map((m) => m[1]!);
    expect(refused).toHaveLength(2);
    for (const line of refused) expect(arabic(errorWords('conflict', line, 'ar')), line).toBe(true);
  });

  it('say each refusal of the backend by its code, with the backend’s own English kept', () => {
    const src = readFileSync(join(SERVER, 'errors.ts'), 'utf8');
    const defaults = [...src.matchAll(/\(m = '([^']+)'(?:,[^)]*)?\) => new ApiError\(\d+, '(\w+)'/g)].map((m) => ({ message: m[1]!, code: m[2]! }));
    expect(defaults.length).toBeGreaterThanOrEqual(15);
    for (const { code, message } of defaults) {
      if (code === 'not_found' || code === 'invalid_request') continue; // a route or a field: said by the core's own message
      const key = `labib.server.error.${code}`;
      expect(SERVER_WORDS_EN[key], key).toBe(message);
      expect(errorWords(code, message, 'en')).toBe(message);
      expect(arabic(errorWords(code, message, 'ar')), `Arabic for ${code}`).toBe(true);
    }
    // every code the backend can refuse with has Arabic, but those whose message is a particular field or route
    const general = CloudErrorCode.options.filter((c) => !['invalid_request', 'not_found', 'conflict'].includes(c));
    expect(general.filter((c) => !AR[`labib.server.error.${c}`])).toEqual([]);
  });

  it('say what became of a plan change’s payment', () => {
    const src = readFileSync(join(SERVER, 'services/billing.ts'), 'utf8');
    const words = [...src.slice(src.indexOf('CHANGE_WORDS = {'), src.indexOf('};', src.indexOf('CHANGE_WORDS = {'))).matchAll(/: '([^']+)'/g)].map((m) => m[1]!);
    expect(words).toHaveLength(7);
    for (const line of words) {
      expect(errorWords('conflict', line, 'en')).toBe(line);
      expect(arabic(errorWords('conflict', line, 'ar')), line).toBe(true);
    }
    expect(errorWords('conflict', 'Something else', 'ar')).toBe('Something else');
  });

  it('say every refusal a customer’s billing buttons can meet', () => {
    const read = (f: string) => readFileSync(join(SERVER, 'services', f), 'utf8');
    const billing = read('billing.ts');
    const table = billing.slice(billing.indexOf('BILLING_WORDS = {'), billing.indexOf('};', billing.indexOf('BILLING_WORDS = {')));
    const names = new Map([...table.matchAll(/^ {2}(\w+): '([^']+)'/gm)].map((m) => [m[1]!, m[2]!]));
    expect(names.size).toBe(7);
    const leaving = /LEAVING_WORDS = '([^']+)'/.exec(read('leaving.ts'))![1]!;
    const spaces = [...read('workspaces.ts').matchAll(/E\.conflict\('([^']+)'\)/g)].map((m) => m[1]!);
    expect(spaces).toHaveLength(3);
    for (const line of [...names.values(), leaving, ...spaces]) {
      expect(errorWords('conflict', line, 'en')).toBe(line);
      const ar = errorWords('conflict', line, 'ar');
      expect(arabic(ar), line).toBe(true);
      // plain words: no tanween, Latin digits, the plan's own word
      expect(ar, ar).not.toMatch(/[\u064b-\u064d\u0660-\u0669\u2013\u2014]|خطة/);
    }
    // a conflict written straight into the billing has no Arabic: only what an operator or the gateway meets may be
    const loose = [...billing.matchAll(/E\.conflict\((['`])(.+?)\1\)/g)].map((m) => m[2]!);
    expect(loose.filter((l) => !/refund|Order \$|open charge/.test(l))).toEqual([]);
    for (const [, name] of billing.matchAll(/BILLING_WORDS\.(\w+)/g)) expect(names.has(name!), name).toBe(true);
  });

  it('keep the core’s particular messages, and anything without a known code, as they came', () => {
    expect(errorWords('internal', 'The bot’s folder is missing', 'ar')).toBe('The bot’s folder is missing');
    expect(errorWords('internal', 'Something went wrong on our side.', 'ar')).toBe('تعذّر تنفيذ الطلب بسبب خطأ في الخادم.');
    expect(errorWords('invalid_params', 'name is required', 'ar')).toBe('name is required');
    expect(errorWords(undefined, 'Cancelled.', 'ar')).toBe('Cancelled.');
    expect(errorWords('on_hold', 'Your payment is on hold.', 'ar')).toBe('دفعتك معلّقة، فحدّث بطاقتك من إدارة الفوترة.');
    expect(errorWords('closed', 'socket closed', 'ar')).toBe('انقطع الاتصال بالكمبيوتر. أعد المحاولة بعد لحظة.');
  });

  it('have Arabic for every English line, and nothing else', () => {
    expect(Object.keys(SERVER_WORDS_AR).sort()).toEqual(Object.keys(SERVER_WORDS_EN).sort());
  });
});

describe('the core’s Plan limits lines in Arabic (Settings › Usage)', () => {
  const ROOT = join(__dirname, '../../../..');
  /** every line the core writes into an agent's limits: quoted text in a `message:`, `unavailable(` or `fail(` */
  function coreLines(file: string): string[] {
    const out = new Set<string>();
    for (const line of readFileSync(join(ROOT, file), 'utf8').split('\n')) {
      // (not the lines that define `fail` and `unavailable`, nor comments)
      if (!/\b(message: |unavailable\(|fail\()/.test(line) || /^\s*(\/\/|\*)|this\.put\(/.test(line)) continue;
      // each quoted string in turn, so the text between two of them is never taken for one
      for (const m of line.matchAll(/'([^']*)'|`([^`]*)`/g)) {
        const text = (m[1] ?? m[2]!).replace(/\$\{[^}]+\}/g, '1.2.3');
        if (text.length >= 12 && /\s/.test(text) && !/^Couldn’t read it/.test(text)) out.add(text);
      }
    }
    return [...out];
  }

  it('say every line the core writes, with numbers and versions kept whole, and English as it came', () => {
    const lines = [...coreLines('apps/desktop/src/main/core/services/limits.ts'), ...coreLines('packages/chat-core/src/limits.ts')];
    expect(lines).toContain('Your own providers: no plan limits');
    expect(lines).toContain('OpenCode Go answered 1.2.3');
    expect(lines.length).toBeGreaterThanOrEqual(20);
    for (const line of lines) {
      expect(limitsLineWords(line, 'en')).toBe(line);
      const ar = limitsLineWords(line, 'ar');
      expect(ar, `Arabic for "${line}"`).not.toBe(line);
      expect(/[؀-ۿ]/.test(ar), ar).toBe(true);
    }
    expect(limitsLineWords('Antigravity 1.11 or newer tells its quota (this is 1.9.2)', 'ar')).toBe('قراءة حصة Antigravity تحتاج إلى الإصدار \u20681.11\u2069 أو أحدث (الحالي \u20681.9.2\u2069)');
  });

  it('read on the Usage page, and an error’s own text set apart', () => {
    expect(limitsMessageWords('Your own providers: no plan limits')).toBe('مزوّدات بحسابك: بلا حدود باقة');
    const now = Date.now();
    const base = { providerId: 'opencode', windows: [], updatedAt: now, source: 'opencode-go' as const };
    expect(limitsStatusWords({ ...base, status: 'unavailable', message: 'Your own providers: no plan limits' }, now)).toBe('مزوّدات بحسابك: بلا حدود باقة');
    expect(limitsStatusWords({ ...base, status: 'error', message: 'OpenCode Go sign-in expired' }, now)).toBe('تعذّرت قراءته: انتهت صلاحية تسجيل الدخول إلى OpenCode Go');
    expect(limitsStatusWords({ ...base, status: 'error', message: 'ECONNRESET' }, now)).toBe('تعذّرت قراءته: \u2068ECONNRESET\u2069');
  });
});

describe('a cloud computer’s share links refusals', () => {
  it('are said by their code, the same words as the share host’s (English) and in Arabic', async () => {
    const { SHARE_ERRORS } = await import('../../share/src/strings');
    for (const [code, { en, ar }] of Object.entries(SHARE_ERRORS)) {
      expect(SERVER_WORDS_EN[`labib.server.error.${code}`], code).toBe(en);
      expect(SERVER_WORDS_AR[`labib.server.error.${code}`], code).toBe(ar);
      expect(errorWords(code, en, 'ar'), code).toBe(ar);
      expect(errorWords(code, en, 'en'), code).toBe(en);
    }
  });
});
