import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Connector } from '@appubot/protocol';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { connectorSummary, joinArgs, reasonWords, refusalReason, splitArgs } from './connectorText';

describe('a local server’s arguments on one line', () => {
  it('splits at spaces and keeps quoted ones whole', () => {
    expect(splitArgs('-y @modelcontextprotocol/server-filesystem "/Users/me/My Files"  --flag')).toEqual(['-y', '@modelcontextprotocol/server-filesystem', '/Users/me/My Files', '--flag']);
    expect(splitArgs("--name 'it\"s' \"\"")).toEqual(['--name', 'it"s', '']);
    expect(splitArgs('   ')).toEqual([]);
  });
  it('joins them back so they split the same', () => {
    for (const args of [['-y', 'pkg'], ['a b', 'c'], ['say "hi"'], ['']]) expect(splitArgs(joinArgs(args))).toEqual(args);
  });
});

describe('a connector’s line in the list', () => {
  const base: Connector = { id: 'c', name: 'X', transport: 'http', args: [], headers: [], env: [], bots: 'all', status: 'connected', tools: [{ name: 'a', on: true }, { name: 'b', on: false }], createdAt: 1 };
  it('says how it is doing, its tools and its bots', () => {
    expect(connectorSummary(base, 3)).toBe('Connected · 1 of 2 tools on · All bots');
    expect(connectorSummary({ ...base, tools: [{ name: 'a', on: true }], bots: ['b1'] }, 3)).toBe('Connected · 1 tool · 1 of 3 bots');
    expect(connectorSummary({ ...base, bots: [] }, 3)).toContain('No bots');
    expect(connectorSummary({ ...base, status: 'error', error: 'Nothing answered at x.' }, 3)).toBe('Nothing answered at x.');
    expect(connectorSummary({ ...base, status: 'signIn' }, 3)).toBe('Sign in to use it');
  });
});

/*
 * LABIB (#84): why a connector can't be used, in the interface's language. The core gives each reason a code with its
 * names (a command's name, a server's host, an HTTP status) and, beside some, what the server or its process said; the
 * line a person reads is said by its code, that detail kept as it came, folded under it.
 */
describe('why a connector can’t be used, in the interface’s language (#84)', () => {
  const base: Connector = { id: 'c', name: 'X', transport: 'stdio', args: [], headers: [], env: [], bots: 'all', status: 'error', tools: [], createdAt: 1 };
  const noCommand: Connector = { ...base, error: 'Couldn\'t start “nopex”: there\'s no such command on this computer.', reason: { code: 'noCommand', params: { command: 'nopex' } } };
  const stopped: Connector = { ...base, error: 'It stopped before answering: npm ERR! 404 Not Found: @x/nope', reason: { code: 'stopped', detail: 'npm ERR! 404 Not Found: @x/nope' } };
  const host: Connector = { ...base, transport: 'http', url: 'https://mcp.example.com/mcp', error: 'Couldn\'t find mcp.example.com: check the address and your connection.', reason: { code: 'hostNotFound', params: { host: 'mcp.example.com' } } };
  const ended: Connector = { ...base, transport: 'http', status: 'signIn', error: 'Its sign-in ended. Sign in again.', reason: { code: 'signInEnded' } };
  const settle = () => new Promise((r) => setTimeout(r, 50));
  const ISO = /[⁨⁩]/g;

  beforeAll(() => { installTranslations(); addTranslations({ ar: TRANSLATIONS.ar }); });
  afterAll(() => setLocale('en', false));

  it('says the line in Arabic in an Arabic window, its names kept whole, and the detail as it came', async () => {
    setLocale('ar', false);
    await settle();
    expect(reasonWords(noCommand.reason, noCommand.error)).toEqual({ line: 'تعذّر تشغيل «⁨nopex⁩»: لا يوجد أمر بهذا الاسم على هذا الكمبيوتر.' });
    expect(reasonWords(stopped.reason, stopped.error)).toEqual({ line: 'توقّف قبل أن يستجيب.', detail: 'npm ERR! 404 Not Found: @x/nope' });
    expect(connectorSummary(host, 1).replace(ISO, '')).toBe('تعذّر العثور على mcp.example.com: تحقّق من العنوان ومن اتصالك.');
    expect(connectorSummary(ended, 1)).toBe('انتهى تسجيل الدخول. سجّل الدخول مرة أخرى.');
    // no English left in the line a person reads (names and product words aside)
    for (const c of [noCommand, stopped, host, ended]) expect(connectorSummary(c, 1).replace(ISO, '').replace(/nopex|mcp\.example\.com/g, '')).not.toMatch(/[A-Za-z]{3,}/);
  });

  it('says it in English in an English window, the core’s own words', async () => {
    setLocale('en', false);
    expect(reasonWords(noCommand.reason, noCommand.error)?.line).toBe(noCommand.error);
    expect(reasonWords(host.reason, host.error)?.line).toBe(host.error);
    expect(reasonWords(stopped.reason, stopped.error)).toEqual({ line: 'It stopped before answering.', detail: 'npm ERR! 404 Not Found: @x/nope' });
    expect(connectorSummary(ended, 1)).toBe('Its sign-in ended. Sign in again.');
  });

  it('keeps the core’s English for a code this window doesn’t know, or a core that sends none', async () => {
    setLocale('ar', false);
    await settle();
    expect(reasonWords({ code: 'fromTheFuture' }, 'Something new.')).toEqual({ line: 'Something new.' });
    expect(connectorSummary({ ...base, error: 'Nothing answered at x.' }, 1)).toBe('Nothing answered at x.');
    // an older core's locked line is still said in Arabic by its words (#81)
    expect(connectorSummary({ ...base, error: 'Its saved values or sign-in can’t be opened on this computer. Enter them again, or sign in again.' }, 1)).toMatch(/^تعذّر فتح القيم المحفوظة/);
  });

  it('reads a refusal’s code from what the core sent with it', async () => {
    expect(refusalReason({ reason: { code: 'twice', params: { name: 'X-A' } } })).toEqual({ code: 'twice', params: { name: 'X-A' } });
    expect(refusalReason({ reason: { params: {} } })).toBeUndefined();
    expect(refusalReason(undefined)).toBeUndefined();
    setLocale('ar', false);
    await settle();
    expect(reasonWords(refusalReason({ reason: { code: 'twice', params: { name: 'X-A' } } }))?.line.replace(ISO, '')).toBe('الترويسة X-A مكرّرة.');
    expect(reasonWords(refusalReason({ reason: { code: 'localNoSignIn' } }))?.line).toBe('لا يحتاج الخادم المحلي إلى تسجيل الدخول: أعطه ما يحتاج إليه في متغيرات بيئته.');
  });
});
