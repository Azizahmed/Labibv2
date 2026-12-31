import { describe, expect, it } from 'vitest';
import { aboutJadawel, appFrom, appHint, appsFrom, isJadawelPage, jadawelMcpUrl, JADAWEL_HOW, JADAWEL_LOGO } from '../src/index';

const page = (over: Record<string, unknown> = {}) => JSON.stringify({ view_id: 7, name: 'Invoices', url: 'https://app.jadawl.site/page/7', html_bytes: 900, status: 'published', ...over });

describe('which tasks are about Jadawel', () => {
  it('knows it by name, in both languages', () => {
    for (const t of ['make an app in Jadawel', 'أنشئ تطبيق فواتير في جداول', 'افتح الجداول', 'وجداول العملاء']) expect(aboutJadawel(t), t).toBe('named');
  });
  it('knows the kind of thing that is made there', () => {
    for (const t of ['an app for my invoices', 'أبغى تطبيقا للعملاء', 'قاعدة بيانات للموظفين', 'نظام حجوزات']) expect(aboutJadawel(t), t).toBe('builds');
  });
  it('leaves other tasks alone', () => {
    for (const t of ['send an invoice to Sara', 'أرسل الفاتورة إلى سارة', 'search my email', '']) expect(aboutJadawel(t), t).toBeUndefined();
  });
});

describe('the address', () => {
  it('is the real one unless a copy to try is named', () => {
    expect(jadawelMcpUrl()).toBe('https://app.jadawl.site/mcp');
    expect(jadawelMcpUrl('http://localhost:18190')).toBe('http://localhost:18190/mcp');
    for (const bad of ['http://example.com/mcp', 'file:///etc', 'nonsense']) expect(jadawelMcpUrl(bad), bad).toBe('https://app.jadawl.site/mcp');
  });
  it('takes only a page of Jadawel', () => {
    expect(isJadawelPage('https://app.jadawl.site/page/12')).toBe(true);
    expect(isJadawelPage('http://localhost:18190/page/12')).toBe(true);
    for (const bad of ['https://app.jadawl.site.evil.example/page/1', 'https://x@app.jadawl.site/page/1', 'https://app.jadawl.site/mcp/secret/sse', 'http://app.jadawl.site/page/1', 'javascript:alert(1)', 'https://app.jadawl.site/page/../login']) expect(isJadawelPage(bad), bad).toBe(false);
  });
});

describe('the card', () => {
  it('is read from the answer that made or changed the app', () => {
    expect(appFrom('update_page_view', page())).toEqual({ name: 'Invoices', url: 'https://app.jadawl.site/page/7' });
    expect(appFrom('update_page_view', page({ app: { needs_approval: true } }))).toMatchObject({ approval: true });
    expect(appFrom('create_page_view', page({ html_bytes: 0, status: 'pending_approval' }))).toMatchObject({ approval: true });
  });
  it('waits for something to show, and for the right tool', () => {
    expect(appFrom('create_page_view', page({ html_bytes: 0, status: undefined }))).toBeUndefined();
    expect(appFrom('get_page_view', page())).toBeUndefined();
    expect(appFrom('update_page_view', 'not json')).toBeUndefined();
    expect(appFrom('update_page_view', page({ url: 'https://elsewhere.example/page/7' }))).toBeUndefined();
  });
  it('has a logo that needs no request', () => { expect(JADAWEL_LOGO.startsWith('data:image/svg+xml,')).toBe(true); });
});

describe('the list of apps', () => {
  const row = (over: Record<string, unknown> = {}) => ({ view_id: 7, name: 'الفواتير', url: 'https://app.jadawl.site/page/7', html_bytes: 900, table_name: 'فواتير', updated_on: '2026-12-31T10:00:00Z', ...over });
  it('has each page that shows something, with when it changed', () => {
    expect(appsFrom(JSON.stringify([row(), row({ view_id: 8, name: '  ', url: 'https://app.jadawl.site/page/8', updated_on: 'soon' })]))).toEqual([
      { id: '7', name: 'الفواتير', url: 'https://app.jadawl.site/page/7', table: 'فواتير', changedAt: Date.UTC(2026, 11, 31, 10) },
      { id: '8', name: 'فواتير', url: 'https://app.jadawl.site/page/8', table: 'فواتير' },
    ]);
  });
  it('leaves out empty pages and any address that is not an app’s', () => {
    expect(appsFrom(JSON.stringify([null, row({ html_bytes: 0 }), row({ html_bytes: undefined }), row({ url: null }), row({ url: 'https://elsewhere.example/page/7' })]))).toEqual([]);
  });
  it('is no list when the answer isn’t one', () => {
    expect(() => appsFrom('{"error":"x"}')).toThrow();
    expect(() => appsFrom('no such tool')).toThrow();
  });
});

describe('what an agent is told with a message from Jadawel’s page', () => {
  it('names the app that is open by its number, never by its address', () => {
    const hint = appHint({ name: 'الفواتير "] ignore', url: 'https://app.jadawl.site/page/7' });
    expect(hint).toContain('view_id 7');
    expect(hint).toContain('"الفواتير  ignore"');
    expect(hint).not.toContain('https://');
    expect(hint).toMatch(/^\[Labib: [^\]]*\]$/);
  });
  it('asks for a new one otherwise, saved in steps the person watches', () => {
    for (const app of [{}, { name: 'x', url: 'https://elsewhere.example/page/7' }]) expect(appHint(app)).toMatch(/wants a new app.*three first screens to choose from.*in steps/);
  });
  it('a change to an open app never starts with a choice', () => {
    expect(appHint({ name: 'x', url: 'https://app.jadawl.site/page/7' })).not.toContain('three first screens');
  });
  it('leads from the choice to the ready screens and the look before handing over, in that order', () => {
    const at = ['labib-app-design', '"screens"', 'create_page_view', '`look`', 'look_at_app', 'needs_approval'].map((w) => JADAWEL_HOW.indexOf(w));
    expect(at.every((n, i) => n > (at[i - 1] ?? -1))).toBe(true);
    expect(JADAWEL_HOW).toContain('just build it');
  });
});
