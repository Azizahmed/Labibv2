/**
 * LABIB: Fix your computer and the cloud account's notices in Arabic. Both were English whatever the interface's
 * language (chat-core `cloudRepair.ts`, the titles in cloudAccount.ts, devicesFull.ts's "removed to make room"). In
 * Arabic every line is Arabic but for names, versions and what the backend writes itself, each set apart (FSI … PDI);
 * English reads exactly as before.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { CloudComputer, CloudRepair } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { kashida } from '@labib/ui/kashida';

const call = vi.fn();
const toast = vi.fn();
vi.mock('../../lib/gateway', async (orig) => ({
  ...(await orig<typeof import('../../lib/gateway')>()),
  localGateway: () => ({ call: (...a: unknown[]) => call(...a) }),
}));
vi.mock('../../lib/store', async (orig) => ({ ...(await orig<typeof import('../../lib/store')>()), pushToast: (t: unknown) => toast(t) }));

const { FixComputerGroup, RepairProgress } = await import('./FixComputer');
const { acceptInvite, inviteToTeam, renameTeam, repairComputer } = await import('./cloudAccount');
const { madeRoomNotice } = await import('./devicesFull');

const NOW = Date.parse('2026-11-05T15:00:00');
const machine = { id: 'cmp_1', region: 'us' as const, version: 13, publicUrl: 'https://abc.agent37.app', hostName: 'Labib Cloud', recentWakes: [] };
const computer = (o: Partial<CloudComputer> = {}): CloudComputer => ({ state: 'asleep', noticeSeq: 0, computer: machine, fix: { latestVersion: 14, upToDate: false }, ...o });
const repair = (o: Partial<CloudRepair> = {}): CloudRepair => ({ id: 'rep_1', kind: 'recover', state: 'restoring', startedAt: NOW - 120_000, updatedAt: NOW, notes: [], backup: { id: 'bk', kind: 'manual', createdAt: Date.parse('2026-11-05T14:58:00') }, ...o });

const FSI = '⁨', PDI = '⁩';
/** a page's words: no tags, no isolates */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/[⁨⁩]/g, '').replace(/&#x27;|&quot;/g, "'");
/** Latin words left: the computer kinds named as they are, the support address */
const english = (text: string): string[] =>
  [...text.replace(/[\w.+-]+@[\w.-]+/g, ' ').matchAll(/[A-Za-z][A-Za-z’']{2,}/g)].map((m) => m[0]).filter((w) => !['Mac', 'Telegram'].includes(w));

beforeAll(async () => {
  (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterAll(() => setLocale('en'));
beforeEach(() => { call.mockReset(); toast.mockReset(); });

const arabic = async () => { setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); };

describe('Fix your computer in Arabic', () => {
  it('the section, a running fix, a finished Reset and a failed Recover say no English', async () => {
    await arabic();
    const section = words(renderToStaticMarkup(createElement(FixComputerGroup, { computer: computer() })));
    expect(english(section)).toEqual([]);
    expect(section).toContain(kashida('إصلاح الكمبيوتر السحابي'));
    expect(section).toContain('الإصدار 13 ← 14');
    for (const r of [repair(), repair({ kind: 'reset', state: 'done' }), repair({ kind: 'update', state: 'done', toVersion: 14 }), repair({ state: 'failed' })]) {
      const html = words(renderToStaticMarkup(createElement(RepairProgress, { repair: r })));
      expect(english(html), `${r.kind} ${r.state}`).toEqual([]);
    }
    expect(words(renderToStaticMarkup(createElement(RepairProgress, { repair: repair() })))).toMatch(/الخطوة 3 من 4/);
    // what the backend says in its own words stays as it is, set apart
    expect(renderToStaticMarkup(createElement(RepairProgress, { repair: repair({ state: 'failed', message: 'Disk full.' }) }))).toContain(`${FSI}Disk full${PDI}.`);
    // a member watching the team's fix: the note in Arabic
    expect(english(words(renderToStaticMarkup(createElement(FixComputerGroup, { computer: computer({ repair: repair() }), admin: false }))))).toEqual([]);
  });

  it('English reads as before', () => {
    setLocale('en');
    const section = words(renderToStaticMarkup(createElement(FixComputerGroup, { computer: computer() })));
    expect(section).toContain('Fix your computer');
    expect(section).toContain('Version 13 → 14. Try this first.');
    expect(words(renderToStaticMarkup(createElement(RepairProgress, { repair: repair() })))).toContain('Recovering your Labib computer');
  });
});

describe('the cloud account’s notices in Arabic', () => {
  it('a failed action, an invite sent, a team joined and nothing to update', async () => {
    await arabic();
    call.mockRejectedValueOnce(new Error('Server error'));
    await renameTeam('t_acme', 'Acme 2');
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'تعذّرت إعادة تسمية الفريق', level: 'error' }));
    call.mockResolvedValueOnce({ id: 't_acme', name: 'Acme', people: [] });
    await inviteToTeam('t_acme', 'omar@example.com', 'member');
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'أُرسلت الدعوة', body: `سيصل إلى ${FSI}omar@example.com${PDI} بريد فيه رابط للانضمام.` }));
    call.mockResolvedValueOnce({ id: 't_acme', name: 'Acme' }).mockResolvedValue({ signedIn: false });
    await acceptInvite('inv_1');
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: `انضممت إلى ${FSI}Acme${PDI}`, body: 'تجده في قائمة الكمبيوترات في الشريط الجانبي.' }));
    call.mockResolvedValueOnce({ message: 'Already on version 14.' });
    await repairComputer({ kind: 'update', requestId: 'r1' });
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'لا شيء لتحديثه' }));
  });

  it('says which device went to make room, its name set apart', async () => {
    await arabic();
    const one = madeRoomNotice([{ id: 'd1', name: 'iPad', platform: 'ios', lastSeenAt: NOW - 3 * 86_400_000 } as never], 5, 'كمبيوتر لبيب الخاص بك', NOW);
    expect(one.title).toBe(`أُزيل «${FSI}iPad${PDI}» لإفساح المجال`);
    expect(one.body).toBe(`الحد الأقصى على كمبيوتر لبيب الخاص بك هو 5 أجهزة. آخر استخدام له قبل ${FSI}3${PDI} ي.`);
    const two = madeRoomNotice([{ id: 'd1', name: 'iPad' }, { id: 'd2', name: '' }] as never, 5, 'X', NOW);
    expect(two.title).toBe(`أُزيلت ${FSI}2${PDI} أجهزة لإفساح المجال`);
    expect(english(two.body)).toEqual(['iPad']);
  });

  it('English reads as before', async () => {
    setLocale('en');
    call.mockRejectedValueOnce(new Error('Server error'));
    await renameTeam('t_acme', 'Acme 2');
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Couldn’t rename the team' }));
    call.mockResolvedValueOnce({ id: 't_acme', name: 'Acme', people: [] });
    await inviteToTeam('t_acme', 'omar@example.com', 'member');
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Invite sent', body: 'omar@example.com gets an email with a link to join.' }));
    expect(madeRoomNotice([{ id: 'd1', name: 'iPad', lastSeenAt: NOW - 3 * 86_400_000 } as never], 5, 'Your Labib computer', NOW).title).toBe('“iPad” was removed to make room');
  });
});
