/**
 * LABIB (wave 4): what the window does with a file the person uploads. Marketplace › Upload skill reads a SKILL.md or
 * a .skill package at once (the computer's own checks, said in the person's language) and sends its bytes, never a
 * path; and a team's room uploads the files attached first, then posts the message carrying them.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { FileAttachment, Skill } from '@appubot/protocol';

const calls: { method: string; params: unknown }[] = [];
const uploads: string[] = [];
vi.mock('../../lib/gateway', async (orig) => ({
  ...(await orig<typeof import('../../lib/gateway')>()),
  rpc: async (method: string, params: unknown) => {
    calls.push({ method, params });
    if (method === 'groups.send') return { id: 'gm_1', groupId: 'grp_1', from: { kind: 'user' }, text: '', mentions: [], hop: 0, createdAt: 1 };
    return [];
  },
  upload: async (f: Blob, name: string): Promise<FileAttachment> => { uploads.push(name); return { id: `file_${uploads.length}`, name, mimeType: f.type, size: f.size, url: '' }; },
}));

const SKILL = '---\nname: tidy-downloads\ndescription: Sorts the Downloads folder by kind.\n---\nSteps.\n';

describe('uploads from the window', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { innerWidth: 1400, addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  addTranslations(TRANSLATIONS);
  const { readUpload, toBase64, UploadedSkill } = await import('./MarketUpload');
  const { sendGroupMessage } = await import('../groups/groups');

  it('reads a SKILL.md into a skill ready to give, its bytes as base64 (no path)', async () => {
    const u = await readUpload(new File([SKILL], 'tidy.md', { type: 'text/markdown' }));
    expect(u).toMatchObject({ state: 'ready', name: 'tidy-downloads', description: 'Sorts the Downloads folder by kind.', files: 1, fileName: 'tidy.md' });
    if (u.state !== 'ready') throw new Error('not ready');
    expect(Buffer.from(u.data, 'base64').toString('utf8')).toBe(SKILL);
    expect(toBase64(new Uint8Array(70_000).fill(65))).toBe(Buffer.alloc(70_000, 65).toString('base64'));
  });

  it('says what is wrong with a bad one, in English and Arabic', async () => {
    const u = await readUpload(new File(['# no frontmatter'], 'x.md'));
    expect(u).toMatchObject({ state: 'failed', reason: 'noFrontmatter' });
    const draw = () => renderToStaticMarkup(createElement(UploadedSkill, { up: u, held: [], onClose: () => undefined }));
    setLocale('en');
    expect(draw()).toContain('Couldn’t upload x.md');
    expect(draw()).toContain('The SKILL.md has no frontmatter');
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 30)); // Labib's Arabic joins the table a moment after the switch
    expect(draw()).toContain('تعذّر رفع x.md');
    expect(draw()).toContain('ترويسة ملف SKILL.md غير موجودة');
    setLocale('en');
    await new Promise((r) => setTimeout(r, 30));
    expect((await readUpload(new File([new Uint8Array(11 * 1024 * 1024)], 'big.skill'))).state === 'failed').toBe(true);
  });

  it('offers Replace theirs when an agent already has a skill of that name', async () => {
    const u = await readUpload(new File([SKILL], 'tidy.md'));
    const held = [{ name: 'tidy-downloads', botId: 'bot_1', description: '', path: '', source: 'user', updatedAt: 1 }] as Skill[];
    const html = renderToStaticMarkup(createElement(UploadedSkill, { up: u, held, onClose: () => undefined }));
    expect(html).toContain('Replace theirs');
    expect(html).toContain('Your agents already have a skill named tidy-downloads');
  });

  it('a chat takes any dropped file as the file itself (a picture as an image), never as a path on this disk', async () => {
    const { splitDropped, tooBig, ATTACH_MAX_BYTES } = await import('../chat/remoteAttachments');
    const isImage = (f: File) => f.type.startsWith('image/');
    const photo = new File(['p'], 'photo.png', { type: 'image/png' });
    const skill = new File(['s'], 'tidy.skill');
    const md = new File(['m'], 'SKILL.md', { type: 'text/markdown' });
    expect(splitDropped([photo, skill, md], false, isImage)).toEqual({ images: [photo], files: [skill, md] });
    // a team's room carries files only: the picture goes as a file
    expect(splitDropped([photo, skill], true, isImage)).toEqual({ images: [], files: [photo, skill] });
    expect(tooBig([{ size: ATTACH_MAX_BYTES + 1, name: 'huge.iso' } as File])?.name).toBe('huge.iso');
    // the composer no longer turns a dropped or picked file into its path ("Files: /home/…" in the prompt)
    const src = (await import('node:fs')).readFileSync(new URL('../chat/Composer.tsx', import.meta.url), 'utf8');
    expect(src).not.toMatch(/pathForFile/);
    expect(src).toMatch(/onBlobs=\{keepFiles\} focus=\{ta\} \/>\s*\) : <AddButton onFiles=\{attachFiles\} onBlobs=\{keepFiles\}/);
  });

  it('a team’s room uploads each attached file, then posts the message with them', async () => {
    calls.length = 0; uploads.length = 0;
    await sendGroupMessage('grp_1', 'grp_1', '', [new File(['a'], 'brief.pdf', { type: 'application/pdf' }), new File(['b'], 'my.skill')]);
    expect(uploads).toEqual(['brief.pdf', 'my.skill']);
    expect(calls).toEqual([{ method: 'groups.send', params: expect.objectContaining({ id: 'grp_1', text: '', attachments: [{ id: 'file_1' }, { id: 'file_2' }] }) }]);
    calls.length = 0;
    await sendGroupMessage('grp_1', 'grp_1', '   ');
    expect(calls).toEqual([]);
  });
});
