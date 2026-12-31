import { describe, expect, it } from 'vitest';
import { aboutJadawel, appFrom, isJadawelPage, jadawelMcpUrl, JADAWEL_LOGO } from '../src/index';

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
