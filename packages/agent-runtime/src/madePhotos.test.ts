/** LABIB: photos an agent makes with its own tool: told from pictures it only looked at, and found in its folder. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { isPhotoTool, pictureOf, PhotoFolder, withoutData } from './madePhotos';
import { TurnAssembler } from './normalize';

const HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]);
const TAIL = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const png = (fill: string): Buffer => Buffer.concat([HEAD, Buffer.from(fill.repeat(40)), TAIL]);

describe('isPhotoTool', () => {
  it.each(['Image generation', 'image_gen', 'mcp__replicate__generate_image', 'generateImage', 'create a picture', 'text_to_image', 'edit_photo', 'Generate Images'])('%s makes pictures', (n) => {
    expect(isPhotoTool([n], 'other')).toBe(true);
  });
  it.each(['Read file', 'browser_take_screenshot', 'list_images', 'view_image', 'image.png', 'imagine', 'general photos'])('%s does not', (n) => {
    expect(isPhotoTool([n], 'other')).toBe(false);
  });
  it('a step that only looks at pictures never does, whatever its title says', () => {
    expect(isPhotoTool(['Read generate_image.png'], 'read')).toBe(false);
    expect(isPhotoTool(['generate_image'], 'computer')).toBe(false);
  });
});

describe('a photo step in the reply', () => {
  const data = png('codex').toString('base64');
  const start: SessionUpdate = { sessionUpdate: 'tool_call', toolCallId: 'ig1', title: 'Image generation', kind: 'other', status: 'in_progress' };
  // as Codex's adapter (codex-acp 2.16) ends it
  const end = {
    sessionUpdate: 'tool_call_update', toolCallId: 'ig1', status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text: 'Revised prompt: a cat' } }, { type: 'content', content: { type: 'image', mimeType: 'image/png', data, uri: '/x/cat.png' } }],
    rawOutput: { status: 'completed', result: data, savedPath: '/x/cat.png' },
  } as SessionUpdate;

  it('shows the photo itself, once, and keeps no copy of it in the step', () => {
    const a = new TurnAssembler();
    a.handle(start, false);
    const ops = a.handle(end, false);
    expect(ops).toHaveLength(2);
    expect(ops[1]).toEqual({ op: 'part', partIndex: 1, part: { type: 'image', mimeType: 'image/png', data } });
    expect(JSON.stringify(ops[0])).not.toContain(data);
    expect(ops[0]).toMatchObject({ part: { type: 'tool_call', content: [{ type: 'text', text: 'Revised prompt: a cat' }], rawOutput: { savedPath: '/x/cat.png' } } });
    // the same end again (some agents repeat it) adds nothing
    expect(a.handle(end, false)).toHaveLength(1);
    // and what it says after is a part of its own
    expect(a.handle({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Here' } }, false)).toMatchObject([{ op: 'delta', partIndex: 2 }]);
  });

  it('leaves a screenshot in its step', () => {
    const a = new TurnAssembler();
    const ops = a.handle({ sessionUpdate: 'tool_call', toolCallId: 's1', title: 'take_screenshot', kind: 'other', status: 'completed', content: [{ type: 'content', content: { type: 'image', mimeType: 'image/png', data } }] }, false);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ part: { content: [{ type: 'image', data }] } });
  });

  it('goes by the raw tool name when the title says something else', () => {
    const a = new TurnAssembler();
    const ops = a.handle({ sessionUpdate: 'tool_call', toolCallId: 's1', title: 'A cat', name: 'mcp__fal__generate_image', kind: 'other', status: 'completed', content: [{ type: 'content', content: { type: 'image', mimeType: 'image/png', data } }] } as SessionUpdate, false);
    expect(ops.map((o) => o.op === 'part' && o.part.type)).toEqual(['tool_call', 'image']);
  });
});

it('withoutData takes a picture out of whatever holds it', () => {
  const d = 'A'.repeat(100);
  expect(withoutData({ a: `data:image/png;base64,${d}`, b: [{ c: d }], n: 1, z: null }, [d])).toEqual({ a: 'data:image/png;base64,[picture]', b: [{ c: '[picture]' }], n: 1, z: null });
});

it('pictureOf knows a picture by its bytes, and one still being written', () => {
  expect(pictureOf(png('x'))).toEqual({ mimeType: 'image/png', whole: true });
  expect(pictureOf(png('x').subarray(0, 40))).toEqual({ mimeType: 'image/png', whole: false });
  expect(pictureOf(Buffer.from('-----BEGIN PRIVATE KEY-----'))).toBeUndefined();
});

describe('PhotoFolder', () => {
  let root: string;
  let dir: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'labib-photos-')); dir = join(root, 'antigravity-cli', 'brain', 's1'); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('gives each new photo once, never what was there before nor the pictures the person attached', () => {
    const f = new PhotoFolder(dir, root);
    expect(f.fresh(true)).toEqual([]); // no folder yet
    mkdirSync(join(dir, '.user_uploaded'), { recursive: true });
    writeFileSync(join(dir, 'old.png'), png('old'));
    f.skip();
    writeFileSync(join(dir, '.user_uploaded', 'mine.png'), png('mine'));
    writeFileSync(join(dir, 'cat_1.png'), png('cat'));
    writeFileSync(join(dir, 'plan.md'), '# plan');
    writeFileSync(join(dir, 'fake.png'), 'not a picture at all, really');
    expect(f.fresh(false)).toEqual([{ mimeType: 'image/png', data: png('cat').toString('base64') }]);
    expect(f.fresh(true)).toEqual([]);
  });

  it('waits for a photo still being written, until the turn is over', () => {
    const f = new PhotoFolder(dir, root);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'half.png'), png('half').subarray(0, 100));
    expect(f.fresh(false)).toEqual([]);
    expect(f.fresh(true)).toHaveLength(1);
  });

  // making a link needs rights Windows seldom gives
  it.skipIf(process.platform === 'win32')('follows no link out of the folder', () => {
    const secret = join(root, 'secret.png');
    writeFileSync(secret, png('secret'));
    mkdirSync(dir, { recursive: true });
    symlinkSync(secret, join(dir, 'a.png'));
    expect(new PhotoFolder(dir, root).fresh(true)).toEqual([]);
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'b.png'), png('b'));
    symlinkSync(elsewhere, join(root, 'antigravity-cli', 'brain', 's2'));
    expect(new PhotoFolder(join(root, 'antigravity-cli', 'brain', 's2'), root).fresh(true)).toEqual([]);
  });
});
