import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { BROWSER_AR, BROWSER_EN } from '../src/browser/strings';
import { BrowserPanel, BrowserView, type BrowserBridge, type BrowserViewProps } from '../src/browser/BrowserPanel';
import {
  boundsOf, bringBack, displayUrl, dockTarget, nextDock, overlaps, pickTab, prune, sendToWindow, siteLabel, tabLabel,
  type DockInputs, type WebTab,
} from '../src/browser/model';

const tab = (id: string, o: Partial<WebTab> = {}): WebTab => ({
  id, threadId: 'th_1', title: `Page ${id}`, url: `https://www.example.com/${id}`, tools: 0, busy: false, loading: false,
  canBack: false, canForward: false, docked: false, ...o,
});
const B = { x: 400, y: 200, width: 360, height: 500 };

describe('the Browser tab\'s rules (model.ts)', () => {
  it('shows the page the person picked, else the one the bot works on, else the first', () => {
    const tabs = [tab('a'), tab('b', { busy: true }), tab('c')];
    expect(pickTab(tabs, 'c')).toBe('c');
    expect(pickTab(tabs, null)).toBe('b');
    expect(pickTab(tabs, 'gone')).toBe('b');
    expect(pickTab([tab('a'), tab('c')], null)).toBe('a');
    expect(pickTab([], 'a')).toBeNull();
  });

  it('docks the page only while nothing can be under it', () => {
    const base: DockInputs = { selected: 'a', inWindow: new Set(), covered: false, dragging: false, bounds: B };
    expect(dockTarget(base)).toBe('a');
    expect(dockTarget({ ...base, selected: null })).toBeNull();
    expect(dockTarget({ ...base, covered: true })).toBeNull(); // a dialog or menu over it
    expect(dockTarget({ ...base, dragging: true })).toBeNull(); // an edge being dragged
    expect(dockTarget({ ...base, bounds: null })).toBeNull(); // no page area
    expect(dockTarget({ ...base, bounds: { ...B, height: 0 } })).toBeNull();
    expect(dockTarget({ ...base, inWindow: new Set(['a']) })).toBeNull(); // the person sent it to its own window
    expect(dockTarget({ ...base, inWindow: new Set(['b']) })).toBe('a');
  });

  it('says to the main process only what changed', () => {
    const first = nextDock(null, 'a', B, 10);
    expect(first).toEqual({ tabId: 'a', bounds: B, radius: 10 });
    expect(nextDock(first, 'a', { ...B }, 10)).toBeNull(); // same place: nothing
    expect(nextDock(first, 'a', { ...B, width: 300 }, 10)).toEqual({ tabId: 'a', bounds: { ...B, width: 300 }, radius: 10 }); // moved
    expect(nextDock(first, 'b', B, 10)).toEqual({ tabId: 'b', bounds: B, radius: 10 }); // another page
    const out = nextDock(first, null, B, 10);
    expect(out).toEqual({ tabId: null }); // taken out, once
    expect(nextDock(out, null, B, 10)).toBeNull();
    expect(nextDock(null, null, null, 10)).toBeNull(); // nothing was docked: nothing to take out
    expect(nextDock(first, 'a', null, 10)).toEqual({ tabId: null }); // the area went away
  });

  it('measures the page area in whole CSS px, from the rect (either side of the window)', () => {
    expect(boundsOf({ left: 10.4, top: 20.6, width: 300.2, height: 400.5 })).toEqual({ x: 10, y: 21, width: 301, height: 400 });
    expect(boundsOf({ left: 0, top: 0, width: 0, height: 100 })).toBeNull();
    expect(overlaps(B, { left: 700, top: 300, right: 900, bottom: 400 })).toBe(true); // a menu over its end edge
    expect(overlaps(B, { left: 0, top: 0, right: 399, bottom: 900 })).toBe(false); // beside it
    expect(overlaps(B, { left: 400, top: 700, right: 600, bottom: 800 })).toBe(false); // under it
  });

  it('remembers the pages sent to their own window until "Show it here", and forgets closed ones', () => {
    let c = sendToWindow({ chosen: null, inWindow: new Set() }, 'a');
    expect(c.chosen).toBe('a');
    expect([...c.inWindow]).toEqual(['a']);
    c = bringBack(sendToWindow(c, 'b'), 'a');
    expect([...c.inWindow]).toEqual(['b']);
    const p = prune(c, [tab('a')]);
    expect(p).toEqual({ chosen: 'a', inWindow: new Set() });
    expect(prune(p, [tab('a')])).toBe(p); // nothing changed: the same object (no new render)
  });

  it('names pages and sites as a person reads them', () => {
    expect(siteLabel('https://www.example.com')).toBe('example.com');
    expect(siteLabel('https://ar.wikipedia.org/wiki/x')).toBe('ar.wikipedia.org');
    expect(siteLabel('not a url')).toBe('not a url');
    expect(tabLabel({ title: '  ', url: 'https://www.example.com/a' })).toBe('example.com');
    expect(tabLabel({ title: 'Home', url: 'https://www.example.com/a' })).toBe('Home');
    expect(displayUrl('https://ar.wikipedia.org/wiki/%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6')).toBe('https://ar.wikipedia.org/wiki/الرياض');
    expect(displayUrl('https://x.com/%E0%A4%A')).toBe('https://x.com/%E0%A4%A'); // malformed: as it came
  });
});

describe('the Browser tab\'s strings', () => {
  it('have Arabic for every English key and English for every Arabic one but its extra plural forms', () => {
    for (const k of Object.keys(BROWSER_EN)) {
      expect(k.startsWith('labib.browser.')).toBe(true);
      expect(BROWSER_AR[k], k).toBeTruthy();
    }
    for (const k of Object.keys(BROWSER_AR)) if (!/_(zero|two|few|many)$/.test(k)) expect(BROWSER_EN[k], k).toBeTruthy();
  });
});

const noop = () => {};
const props = (o: Partial<BrowserViewProps> = {}): BrowserViewProps => ({
  botName: 'Rasikh', data: null, failure: null, selected: null, inWindow: false,
  onSelect: noop, onClose: noop, onNav: noop, onShowHere: noop, onRevoke: noop, onRetry: noop, ...o,
});
const twoPages = {
  tabs: [
    tab('t1', { title: 'Flights from Riyadh to Jeddah', url: 'https://travel.example.com/flights', busy: true, tools: 3, canBack: true }),
    tab('t2', { title: 'الرياض - ويكيبيديا', url: 'https://ar.wikipedia.org/wiki/%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6' }),
  ],
  sites: [{ threadId: 'th_1', site: 'https://travel.example.com' }],
};
const html = (o: Partial<BrowserViewProps>) => renderToStaticMarkup(createElement(BrowserView, props(o)));

describe('the Browser tab, drawn', () => {
  beforeAll(() => installTranslations());

  it('shows the bot\'s pages, the one it works on with its banner, the page\'s row and the allowed sites', () => {
    setLocale('en');
    const out = html({ data: twoPages, selected: 't1', threadTitle: () => 'Trip planning' });
    expect(out).toContain('role="tablist"');
    expect(out).toContain('aria-label="Rasikh’s pages"');
    expect(out).toContain('Flights from Riyadh to Jeddah');
    expect(out).toContain('الرياض - ويكيبيديا');
    expect(out).toMatch(/aria-selected="true"[^>]*title="https:\/\/travel\.example\.com\/flights"/);
    expect(out).toContain('Rasikh is working on this page');
    expect(out).toContain('Click in the page to take over.');
    expect(out).toContain('aria-label="Back"');
    expect(out).toMatch(/aria-label="Forward"[^>]*disabled/);
    expect(out).toContain('aria-label="Reload"');
    expect(out).toContain('aria-label="Open in its own window"');
    expect(out).toContain('3 tools');
    expect(out).toContain('<bdi class="lb-br-url" dir="ltr">https://travel.example.com/flights</bdi>');
    expect(out).toContain('Allowed sites');
    expect(out).toContain('travel.example.com');
    expect(out).toContain('In “Trip planning”');
    expect(out).toContain('aria-label="Remove travel.example.com"');
    expect(out).toContain('class="lb-br-page"');
  });

  it('shows no banner on a page the bot is not working on, and Stop while a page loads', () => {
    setLocale('en');
    const out = html({ data: { ...twoPages, tabs: [twoPages.tabs[1]!, { ...twoPages.tabs[0]!, busy: false, loading: true }] }, selected: 't1' });
    expect(out).not.toContain('is working on this page');
    expect(out).toContain('aria-label="Stop loading"');
    expect(out).not.toContain('aria-label="Reload"');
  });

  it('says where a page sent to its own window is, with Show it here', () => {
    setLocale('en');
    const out = html({ data: twoPages, selected: 't1', inWindow: true });
    expect(out).toContain('This page is open in its own window.');
    expect(out).toContain('Show it here');
    expect(out).toMatch(/aria-label="Open in its own window"[^>]*disabled/);
  });

  it('asks the person to have the bot open a site when it has no page, and says when the browser is missing', () => {
    setLocale('en');
    const empty = html({ data: { tabs: [], sites: [] } });
    expect(empty).toContain('No page open. Ask Rasikh to open a website.');
    expect(empty).toContain('No site is allowed yet. Rasikh asks you the first time it uses one.');
    expect(empty).not.toContain('role="tablist"');
    expect(html({ failure: 'unavailable' })).toContain('The browser isn’t available here.');
    const failed = html({ failure: 'failed' });
    expect(failed).toContain('Couldn’t load Rasikh’s pages.');
    expect(failed).toContain('>Try again</button>');
    expect(html({})).toContain('Loading…');
  });

  it('reads in Arabic once the interface is, with the addresses left to right', async () => {
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = html({ data: twoPages, selected: 't2', threadTitle: () => 'تخطيط الرحلة' });
    expect(out).toContain('aria-label="صفحات Rasikh"');
    expect(out).toContain('aria-label="رجوع"');
    expect(out).toContain('aria-label="افتحها في نافذة مستقلة"');
    expect(out).toContain('<bdi class="lb-br-url" dir="ltr">https://ar.wikipedia.org/wiki/الرياض</bdi>');
    expect(out).toContain('المواقع المسموح بها');
    expect(out).toContain('في «تخطيط الرحلة»');
    expect(out).toContain('>إزالة</button>');
    const busy = html({ data: twoPages, selected: 't1' });
    // the interface's direction, not the first letter's: a Latin bot name must not turn the Arabic sentence around
    expect(busy).toContain('<strong>Rasikh يعمل على هذه الصفحة</strong>');
    expect(out).toContain('<span class="lb-br-site-chat">في «تخطيط الرحلة»</span>');
    expect(busy).toContain('3 أدوات');
    expect(html({ data: { tabs: [], sites: [] } })).toContain('لا توجد صفحة مفتوحة. اطلب من Rasikh أن يفتح موقعًا.');
    setLocale('en');
  });

  it('starts by loading (the bridge answers after the first draw)', () => {
    setLocale('en');
    const bridge: BrowserBridge = { call: () => new Promise(() => {}), onChanged: () => noop };
    const out = renderToStaticMarkup(createElement(BrowserPanel, { bridge, bot: { id: 'bot_1', name: 'Rasikh' } }));
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('Loading…');
  });
});
