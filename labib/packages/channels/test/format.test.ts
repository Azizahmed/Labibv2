/** Markdown in each platform's format, and cut to its limits without breaking code blocks. */
import { describe, expect, it } from 'vitest';
import { chunk, fromSlack, fromTeamsHtml, platformChunks, toPlatform } from '../src';

const MD = [
  '# Plan',
  'Some **bold**, *italic*, ~~gone~~ and `a <b> & c` with a [link](https://x.test/?a=1&b=2).',
  '- one',
  '* two',
  '> quoted **words**',
  '```ts',
  'const a = 1 < 2 && **not bold**;',
  '```',
  '| a | b |',
  '|---|---|',
  '| 1 | 2 |',
].join('\n');

describe('toPlatform', () => {
  it('writes Slack mrkdwn, escaping what Slack reads as markup', () => {
    expect(toPlatform(MD, 'slack').split('\n')).toEqual([
      '*Plan*',
      'Some *bold*, _italic_, ~gone~ and `a &lt;b&gt; &amp; c` with a <https://x.test/?a=1&b=2|link>.',
      '• one',
      '• two',
      '>quoted *words*',
      '```',
      'const a = 1 &lt; 2 &amp;&amp; **not bold**;',
      '```',
      '```',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '```',
    ]);
  });

  it('writes WhatsApp’s marks, with links spelled out', () => {
    const out = toPlatform(MD, 'whatsapp').split('\n');
    expect(out[0]).toBe('*Plan*');
    expect(out[1]).toBe('Some *bold*, _italic_, ~gone~ and `a <b> & c` with a link (https://x.test/?a=1&b=2).');
    expect(out[2]).toBe('• one');
    expect(out[6]).toBe('const a = 1 < 2 && **not bold**;');
  });

  it('leaves Discord’s and Teams’ Markdown as it is, but for headings they don’t draw and tables', () => {
    const discord = toPlatform(MD, 'discord');
    expect(discord).toContain('# Plan');
    expect(discord).toContain('Some **bold**, *italic*, ~~gone~~');
    expect(discord).toContain('```ts');
    expect(toPlatform('#### Small', 'discord')).toBe('**Small**');
    expect(toPlatform('# Big', 'teams')).toBe('**Big**');
    expect(toPlatform('| a |\n| 1 |', 'teams')).toBe('```\n| a |\n| 1 |\n```');
  });
});

describe('chunk', () => {
  it('keeps short text whole, and cuts long text between paragraphs', () => {
    expect(chunk('hello', 100)).toEqual(['hello']);
    const paras = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ${'word '.repeat(20)}`.trim());
    const parts = chunk(paras.join('\n\n'), 400);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(400);
    expect(parts.join('\n\n').replace(/\s+/g, ' ')).toBe(paras.join(' ').replace(/\s+/g, ' '));
  });

  it('closes a code block at a cut and opens it again in the next message', () => {
    const code = ['```py', ...Array.from({ length: 60 }, (_, i) => `print(${i})  # a line of code`), '```'].join('\n');
    const parts = chunk(`Here:\n${code}\nDone.`, 500);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(500);
      expect((p.match(/```/g) ?? []).length % 2).toBe(0);
    }
    expect(parts[1]!.startsWith('```py')).toBe(true);
    expect(parts.at(-1)!.endsWith('Done.')).toBe(true);
  });

  it('cuts a line longer than a message at spaces', () => {
    const parts = chunk('word '.repeat(1000), 2000);
    expect(parts.length).toBe(3);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(2000);
  });

  it('cuts to each platform’s own limit', () => {
    const long = 'x '.repeat(5000);
    for (const p of platformChunks(long, 'discord')) expect(p.length).toBeLessThanOrEqual(2000);
    for (const p of platformChunks(long, 'whatsapp')) expect(p.length).toBeLessThanOrEqual(4096);
  });
});

describe('incoming text', () => {
  it('reads Slack’s markup as plain words', () => {
    expect(fromSlack('see <https://a.test|the doc> or <https://b.test> in <#C1|general> &lt;3 &amp; more')).toBe('see the doc (https://a.test) or https://b.test in #general <3 & more');
  });
  it('reads Teams’ HTML as plain words', () => {
    expect(fromTeamsHtml('<p>Hi <b>there</b></p><p>line&nbsp;two &amp; more</p>')).toBe('Hi there\n\nline two & more');
  });
});
