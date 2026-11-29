import { describe, expect, it } from 'vitest';
import { MAX_TOOLS, readTools } from '../src/registry';
import { SiteGrants, siteOf } from '../src/permissions';

describe('readTools: what a page reports is not trusted', () => {
  it('keeps the tools, their schema (object or JSON text, as Chromium gives it) and the annotations that matter', () => {
    const tools = readTools(JSON.stringify([
      { name: 'add', description: 'Add two numbers', inputSchema: { type: 'object', properties: { a: { type: 'number' } } }, annotations: { readOnlyHint: true, debugging: true } },
      { name: 'search_form', title: 'Search', description: 'Search the site', inputSchema: '{"type":"object","properties":{"q":{"type":"string"}}}' },
    ]));
    expect(tools).toEqual([
      { name: 'add', description: 'Add two numbers', inputSchema: { type: 'object', properties: { a: { type: 'number' } } }, annotations: { readOnlyHint: true } },
      { name: 'search_form', title: 'Search', description: 'Search the site', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
    ]);
  });

  it('drops what is not a tool, names out of the spec, repeats, and anything past the limit', () => {
    expect(readTools('not json')).toEqual([]);
    expect(readTools({ name: 'x' })).toEqual([]);
    const tools = readTools([
      null, 5, { description: 'no name' }, { name: 'has space', description: 'x' }, { name: 'a'.repeat(129), description: 'x' },
      { name: 'ok', description: 'first' }, { name: 'ok', description: 'second' },
      ...Array.from({ length: 150 }, (_, i) => ({ name: `t${i}`, description: 'x' })),
    ]);
    expect(tools).toHaveLength(MAX_TOOLS);
    expect(tools[0]).toEqual({ name: 'ok', description: 'first' });
  });

  it('cuts long descriptions, strips control and direction-override characters, drops huge or non-JSON schemas', () => {
    const [t] = readTools([{ name: 'x', description: `  hi‮there\u0007${'y'.repeat(5000)}`, inputSchema: { big: 'z'.repeat(50_000) } }]);
    expect(t!.description.startsWith('hithere')).toBe(true);
    expect(t!.description.length).toBeLessThanOrEqual(4001);
    expect(t!.inputSchema).toBeUndefined();
    expect(readTools([{ name: 'y', description: 'd', inputSchema: '{broken' }])[0]!.inputSchema).toBeUndefined();
    expect(readTools([{ name: 'z', description: 'd', inputSchema: [1, 2] }])[0]!.inputSchema).toBeUndefined();
  });
});

describe('sites and the user\'s permission', () => {
  it('a site is the page\'s origin, for http(s) only', () => {
    expect(siteOf('https://shop.example/cart?x=1')).toBe('https://shop.example');
    expect(siteOf('http://localhost:3000/a')).toBe('http://localhost:3000');
    expect(siteOf('https://pay.shop.example/')).toBe('https://pay.shop.example');
    expect(siteOf('file:///etc/passwd')).toBeUndefined();
    expect(siteOf('javascript:alert(1)')).toBeUndefined();
    expect(siteOf('nonsense')).toBeUndefined();
  });

  it('asks once per site per chat, keeps an Allow, not a refusal, and raises one card for calls at once', async () => {
    const g = new SiteGrants();
    let asked = 0;
    let answer: 'allowed' | 'declined' = 'declined';
    const ask = async () => { asked += 1; await new Promise((r) => setTimeout(r, 10)); return answer; };
    expect(await g.ensure('chat1', 'https://a.example', ask)).toBe('declined');
    expect(await g.ensure('chat1', 'https://a.example', ask)).toBe('declined');
    expect(asked).toBe(2);
    answer = 'allowed';
    const both = await Promise.all([g.ensure('chat1', 'https://a.example', ask), g.ensure('chat1', 'https://a.example', ask)]);
    expect(both).toEqual(['allowed', 'allowed']);
    expect(asked).toBe(3);
    expect(await g.ensure('chat1', 'https://a.example', ask)).toBe('allowed');
    expect(asked).toBe(3);
    // another chat, another site: asked again
    answer = 'declined';
    expect(await g.ensure('chat2', 'https://a.example', ask)).toBe('declined');
    expect(await g.ensure('chat1', 'https://b.example', ask)).toBe('declined');
    expect(g.sites('chat1')).toEqual(['https://a.example']);
    g.forget('chat1');
    expect(g.has('chat1', 'https://a.example')).toBe(false);
  });

  it('a card that fails counts as unanswered', async () => {
    const g = new SiteGrants();
    expect(await g.ensure('c', 'https://a.example', () => Promise.reject(new Error('gone')))).toBe('unanswered');
    expect(g.has('c', 'https://a.example')).toBe(false);
  });
});
