import { describe, expect, it } from 'vitest';
import {
  RESULT_KEPT_CHARS, clientCapabilities, fallbackLine, keptInput, keptResult, resourceUi, resultText, toolUi, visibleToApp, visibleToModel,
} from '../src/spec';
import { allowAttribute, approvedCsp, buildCsp, cleanOrigins, grantedPermissions } from '../src/csp';

describe('the extension’s names', () => {
  it('advertises the UI extension with its one content type', () => {
    expect(clientCapabilities()).toEqual({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } });
  });
});

describe('a tool’s interface', () => {
  it('reads _meta.ui, and the deprecated flat key', () => {
    expect(toolUi({ ui: { resourceUri: 'ui://weather/view', visibility: ['model', 'app'] } })).toEqual({ resourceUri: 'ui://weather/view', visibility: ['model', 'app'] });
    expect(toolUi({ 'ui/resourceUri': 'ui://old/one' })).toEqual({ resourceUri: 'ui://old/one' });
    expect(toolUi({ ui: { resourceUri: 'https://not-ui/x' } })).toBeUndefined();
    expect(toolUi({ ui: { visibility: ['app', 'nobody'] } })).toEqual({ visibility: ['app'] });
    expect(toolUi(undefined)).toBeUndefined();
    expect(toolUi({ other: 1 })).toBeUndefined();
  });

  it('is visible to both the model and the app unless it says otherwise', () => {
    expect(visibleToModel(undefined)).toBe(true);
    expect(visibleToApp(undefined)).toBe(true);
    expect(visibleToModel({ visibility: ['app'] })).toBe(false);
    expect(visibleToApp({ visibility: ['app'] })).toBe(true);
    expect(visibleToApp({ visibility: ['model'] })).toBe(false);
  });

  it('reads a resource’s _meta.ui leniently', () => {
    expect(resourceUi({ ui: { csp: { connectDomains: ['https://api.x.com', 7], resourceDomains: [] }, permissions: { camera: {}, clipboardWrite: {}, nope: {} }, prefersBorder: false, domain: 'x' } }))
      .toEqual({ csp: { connectDomains: ['https://api.x.com'] }, permissions: { camera: {}, clipboardWrite: {} }, prefersBorder: false });
    expect(resourceUi({})).toBeUndefined();
  });
});

describe('a tool’s result as the chat keeps it', () => {
  it('keeps the specification’s fields', () => {
    expect(keptResult({ content: [{ type: 'text', text: 'Sunny' }], structuredContent: { t: 72 }, _meta: { at: 1 }, extra: 'x', isError: false }))
      .toEqual({ content: [{ type: 'text', text: 'Sunny' }], structuredContent: { t: 72 }, _meta: { at: 1 } });
    expect(keptResult(null)).toEqual({ content: [] });
  });

  it('keeps only the words of a result too large for a message', () => {
    const big = keptResult({ content: [{ type: 'text', text: 'hello' }], structuredContent: { rows: 'x'.repeat(RESULT_KEPT_CHARS) }, isError: true });
    expect(big).toEqual({ content: [{ type: 'text', text: 'hello' }], isError: true });
  });

  it('keeps an input only while it is small', () => {
    expect(keptInput({ city: 'Riyadh' })).toEqual({ city: 'Riyadh' });
    expect(keptInput({ blob: 'x'.repeat(60_000) })).toEqual({});
    expect(keptInput('nope')).toEqual({});
  });

  it('says the tool’s words, else its structured content', () => {
    expect(resultText({ content: [{ type: 'text', text: 'a' }, { type: 'image', data: '' }, { type: 'text', text: 'b' }] })).toBe('a\nb');
    expect(resultText({ content: [], structuredContent: { n: 1 } })).toBe('{"n":1}');
  });

  it('stands for the app in one plain line elsewhere', () => {
    expect(fallbackLine({ connector: 'Weather', tool: 'get_weather', text: 'Sunny,\n 72°F' })).toBe('[Weather app (get_weather)] Sunny, 72°F');
    expect(fallbackLine({ connector: 'W', tool: 't', text: '' })).toBe('[W app (t)]');
    expect(fallbackLine({ connector: 'W', tool: 't', text: 'x'.repeat(50) }, 10)).toBe(`[W app (t)] ${'x'.repeat(9)}…`);
  });
});

describe('the view’s sandbox', () => {
  it('is restrictive when the resource declares nothing', () => {
    const csp = buildCsp(undefined);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'unsafe-inline'");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain('sandbox allow-scripts allow-forms');
    expect(csp).not.toContain("'self'");
    expect(csp).not.toContain('allow-same-origin');
  });

  it('opens each declared kind of origin in its own directives only', () => {
    const csp = buildCsp({ connectDomains: ['https://api.weather.com', 'wss://live.weather.com'], resourceDomains: ['https://cdn.jsdelivr.net', 'https://*.cloudflare.com'], frameDomains: ['https://www.youtube.com'], baseUriDomains: ['https://cdn.example.com'] });
    expect(csp).toContain('connect-src https://api.weather.com wss://live.weather.com');
    expect(csp).toContain("script-src 'unsafe-inline' https://cdn.jsdelivr.net https://*.cloudflare.com");
    expect(csp).toContain("style-src 'unsafe-inline' https://cdn.jsdelivr.net https://*.cloudflare.com");
    expect(csp).toContain('img-src data: blob: https://cdn.jsdelivr.net https://*.cloudflare.com');
    expect(csp).toContain('font-src data: https://cdn.jsdelivr.net');
    expect(csp).toContain('frame-src https://www.youtube.com');
    expect(csp).toContain('base-uri https://cdn.example.com');
    expect(csp.match(/api\.weather\.com/g)).toHaveLength(1);
  });

  it('never takes a declared origin that could widen or break the policy', () => {
    const evil = ["https://ok.com; script-src *", '*', 'https:', "'unsafe-eval'", 'data:', 'http://example.com', 'https://a b.com', 'javascript:alert(1)'];
    const { ok, dropped } = cleanOrigins(['https://ok.com', 'http://localhost:5173', ...evil]);
    expect(ok).toEqual(['https://ok.com', 'http://localhost:5173']);
    expect(dropped).toEqual(evil);
    const csp = buildCsp({ connectDomains: evil, resourceDomains: evil });
    expect(csp).toContain("connect-src 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp.split(';')).toHaveLength(12);
    expect(approvedCsp({ connectDomains: evil })).toEqual({});
  });

  it('grants writing to the clipboard and nothing else', () => {
    const all = { camera: {}, microphone: {}, geolocation: {}, clipboardWrite: {} } as const;
    expect(grantedPermissions(all)).toEqual({ clipboardWrite: {} });
    expect(allowAttribute(grantedPermissions(all))).toBe('clipboard-write');
    expect(allowAttribute(grantedPermissions({ camera: {} }))).toBe('');
  });
});
