import { describe, expect, it, vi } from 'vitest';
import { createWebMcpHost, type CallerContext, type WebCore } from '../src/host';
import { extractHtmlText, tryFastRead } from '../src/fastRead';
import { MATERIAL_LINE } from '../src/readout';
import { FakeBrowser } from './fakePage';

const chat: CallerContext = { threadId: 't1', botId: 'b1' };

function makeHost(fastFetch?: typeof fetch) {
  const core: WebCore = {
    deps: { systemLanguage: () => 'ar-SA' },
    log: { info: () => undefined, warn: () => undefined },
    s: {
      agentBridge: { ask: async () => ({ answer: 'Allow' }) },
      bots: { get: () => ({ name: 'لبيب' }) },
      threads: { get: () => ({ botId: 'b1' }) },
    },
    bus: { emit: () => undefined },
  };
  const browser = new FakeBrowser({ 'https://news.example/': () => ({ title: 'Browser News' }) });
  browser.html['https://news.example/'] = '<title>Browser News</title><body><h1>الهلال يستعد للديربي</h1><p>محتوى الصفحة من المتصفح.</p></body>';
  const openSpy = vi.spyOn(browser, 'open');
  const host = createWebMcpHost(core, browser, { windowless: true, ...(fastFetch ? { fastFetch } : {}) });
  return { host, browser, openSpy };
}

describe('fast HTTP read path and 1-shot web_open', () => {
  it('extractHtmlText strips scripts/styles/tags and decodes HTML entities cleanly', () => {
    const html = `<html><head><title>أخبار &amp; نتائج الهلال</title><style>body{color:red}</style></head>
      <body><script>var secret = "ignore";</script><h1>الهلال ضد النصر</h1><p>الجمعة 1 يناير &laquo;الأول بارك&raquo;</p></body></html>`;
    const out = extractHtmlText(html);
    expect(out.title).toBe('أخبار & نتائج الهلال');
    expect(out.text).toContain('الهلال ضد النصر');
    expect(out.text).toContain('«الأول بارك»');
    expect(out.text).not.toContain('secret');
    expect(out.text).not.toContain('color:red');
  });

  it('tryFastRead returns fenced text for readable 200 HTML and null for JS shells, challenges, or errors', async () => {
    const longArticle = `<title>مباراة الهلال القادمة</title><body><article>${'يستعد نادي الهلال لمواجهة النصر في قمة الجولة السابعة عشرة من دوري روشن السعودي للمحترفين على ملعب الأول بارك في الرياض. '.repeat(5)}</article></body>`;
    const okFetch = vi.fn(async () => new Response(longArticle, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })) as unknown as typeof fetch;
    const ok = await tryFastRead('https://news.example/match', 'https://news.example', 12_000, okFetch);
    expect(ok).toContain(MATERIAL_LINE);
    expect(ok).toContain('<page-data site="https://news.example" tool="web_open">');
    expect(ok).toContain('مباراة الهلال القادمة');
    expect(ok).toContain('دوري روشن السعودي');

    // SPA shell with too little text falls back to real browser
    const spaFetch = vi.fn(async () => new Response('<html><head><title>App</title></head><body><div id="root"></div></body></html>', { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    expect(await tryFastRead('https://spa.example/', 'https://spa.example', 12_000, spaFetch)).toBeNull();

    // Anti-bot challenge falls back to real browser
    const cfFetch = vi.fn(async () => new Response(`<html><head><title>Just a moment...</title></head><body>${'Checking your browser before accessing the site. '.repeat(15)}</body></html>`, { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    expect(await tryFastRead('https://cf.example/', 'https://cf.example', 12_000, cfFetch)).toBeNull();

    // HTTP 403 falls back to real browser so refusalNote reports the status accurately
    const errFetch = vi.fn(async () => new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    expect(await tryFastRead('https://blocked.example/', 'https://blocked.example', 12_000, errFetch)).toBeNull();
  });

  it('web_open with read: true and close: true uses fastFetch without launching the browser', async () => {
    const html = `<title>آخر أخبار الهلال</title><body><main>${'أعلن نادي الهلال عن آخر استعداداته قبل مواجهة الديربي في الجولة السابعة عشرة من دوري روشن السعودي للمحترفين. '.repeat(5)}</main></body>`;
    const fastFetch = vi.fn(async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })) as unknown as typeof fetch;
    const { host, openSpy } = makeHost(fastFetch);

    const res = await host.call(chat, 'web_open', { url: 'https://news.example/', read: true, close: true });
    expect(res.isError).toBeUndefined();
    expect(res.text).toContain('آخر أخبار الهلال');
    expect(res.text).toContain('استعداداته قبل مواجهة الديربي');
    expect(openSpy).not.toHaveBeenCalled();
    expect(host.tabs('b1').tabs).toHaveLength(0);
  });

  it('falls back to the real browser when fastFetch returns null and still returns text + closes in 1 step', async () => {
    const spaFetch = vi.fn(async () => new Response('<div id="root"></div>', { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    const { host, openSpy } = makeHost(spaFetch);

    const res = await host.call(chat, 'web_open', { url: 'https://news.example/', read: true, close: true });
    expect(res.isError).toBeUndefined();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(res.text).toContain('الهلال يستعد للديربي');
    // tab was closed immediately after reading
    expect(host.tabs('b1').tabs).toHaveLength(0);
  });

  it('web_open with read: true and close omitted reads inline and keeps the tab open for interaction', async () => {
    const { host, openSpy } = makeHost();
    const res = await host.call(chat, 'web_open', { url: 'https://news.example/', read: true });
    expect(res.isError).toBeUndefined();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(res.text).toContain('Tab 1: “Browser News”');
    expect(res.text).toContain('الهلال يستعد للديربي');
    expect(host.tabs('b1').tabs).toHaveLength(1);
  });
});
