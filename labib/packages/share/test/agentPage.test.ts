/**
 * A shared agent's page: in the reader's language, with no script and nothing the sharer wrote taken as markup (a name
 * or a skill with HTML in it stays text), "Add to Labib" as the app's own link to this very page, and the file's
 * download named safely.
 */
import { describe, expect, it } from 'vitest';
import { parseAgentDeepLink } from '@appubot/protocol';
import { LABIB_TOKENS, LOGO_COLORS, LOGO_COLORS_DARK, markSvg } from '@labib/brand';
import { AGENT_PAGE_CSP, agentDocument, agentPackageHeaders, readerLang } from '../src/agentPage';

const LINK = `https://ab12cd34ef.c.labib.bot/p/${'Z'.repeat(43)}`;
const CARD = { name: 'Ledger <script>alert(1)</script>', job: 'Books "and" <b>invoices</b>', skills: [{ name: 'file-invoice', description: '<img src=x onerror=alert(1)>' }] };

describe('a shared agent’s page', () => {
  it('follows the reader’s language, by their browser’s order', () => {
    expect(readerLang('ar-SA,ar;q=0.9,en;q=0.8', 'en')).toBe('ar');
    expect(readerLang('fr-FR,en;q=0.5,ar;q=0.4', 'ar')).toBe('en');
    expect(readerLang('en;q=0.2, ar;q=0.9', 'en')).toBe('ar');
    expect(readerLang('fr', 'ar')).toBe('ar');
    expect(readerLang(undefined, 'en')).toBe('en');
  });

  it('shows the agent as text, Add to Labib and the file, and runs nothing', () => {
    const en = agentDocument(CARD, { link: LINK, lang: 'en', expiresAt: Date.UTC(2027, 0, 7) });
    expect(en).not.toMatch(/<script|<img/i);
    expect(en).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(en).toContain('Ledger &lt;script&gt;');
    expect(en).toContain('Add to Labib');
    expect(en).toContain('href="?get=package" download');
    expect(en).toContain('Made with Labib');
    expect(en).toContain('dir="ltr"');
    const href = /href="(labib:[^"]+)"/.exec(en)![1]!.replace(/&amp;/g, '&');
    expect(parseAgentDeepLink(href)).toBe(LINK);
    const ar = agentDocument({ ...CARD, skills: [] }, { link: LINK, lang: 'ar', expiresAt: Date.UTC(2027, 0, 7) });
    expect(ar).toContain('dir="rtl"');
    expect(ar).toContain('إضافة إلى لبيب');
    expect(ar).toContain('صُنع بلبيب');
    expect(ar).toContain('ليست له مهارات');
    expect(AGENT_PAGE_CSP).toContain("default-src 'none'");
    expect(AGENT_PAGE_CSP).not.toContain('script-src');
  });

  it('wears the brand’s charcoal, and its mark turns over on a dark ground: a white tile, dark eyes', () => {
    const page = agentDocument(CARD, { link: LINK, lang: 'en', expiresAt: Date.UTC(2027, 0, 7) });
    expect(page).toContain(`--accent:${LABIB_TOKENS.light.moss};--accent-fg:${LABIB_TOKENS.light.onMoss}`);
    expect(page).toContain(`.brand rect{fill:${LOGO_COLORS_DARK.tile};}.brand rect+rect{fill:${LOGO_COLORS_DARK.eyes};}`);
    // which holds while the drawing is the tile, then its two eyes
    expect([...markSvg.matchAll(/<(rect|path|circle|g)\b[^>]*fill="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([['rect', LOGO_COLORS.tile], ['rect', LOGO_COLORS.eyes], ['rect', LOGO_COLORS.eyes]]);
  });

  it('names the download safely and keeps it a file', () => {
    const hd = agentPackageHeaders('../Ledger "x"', 120);
    expect(hd['content-disposition']).toBe('attachment; filename="ledger-x.labib-agent"');
    expect(hd['content-type']).toBe('application/vnd.labib.agent+zip');
    expect(hd['content-security-policy']).toContain('sandbox');
    expect(hd['content-length']).toBe('120');
  });
});
