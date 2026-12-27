/** what a browser gets of the app's stylesheets: Thmanyah's title face, Plex in place of its others, and Arabic in code still joined */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LABIB_FONT, DEFAULT_WEB_LABIB_FONT, LABIB_FONT_IDS, WEB_LABIB_FONT_IDS } from './index';
import { servesThmanyah, webFontsCss } from './webFonts';

const sheets = readdirSync(__dirname).filter((f) => f.endsWith('.css'));
const web = Object.fromEntries(sheets.map((f) => [f, webFontsCss(readFileSync(join(__dirname, f), 'utf8'))]));
const prop = (css: string, name: string) => css.match(new RegExp(`${name}: ([^;]+);`))?.[1]?.split(',').map((f) => f.trim().replace(/"/g, '')) ?? [];

describe('the web version’s fonts', () => {
  it('leave the text faces of Thmanyah out of every stylesheet, and every file they name is in the package', () => {
    expect(sheets).toEqual(expect.arrayContaining(['theme.css', 'labib-theme.css', 'fonts.css']));
    for (const [name, css] of Object.entries(web)) {
      expect(css.replace(/thmanyah ?serif ?display/gi, ''), name).not.toMatch(/thmanyah/i);
      expect(css, name).not.toMatch(/IBMPlex[\w-]+\.ttf/);
      for (const m of css.matchAll(/url\('\.\.\/([^']+)'\)/g)) expect(existsSync(join(__dirname, '..', m[1]!)), m[1]).toBe(true);
    }
  });

  it('draw the titles in Thmanyah Serif Display, as the desktop does', () => {
    expect(prop(web['fonts.css']!, '--font-heading')[0]).toBe('Thmanyah Serif Display');
    expect(web['fonts.css']!.match(/@font-face \{ font-family: 'Thmanyah Serif Display'/g)).toHaveLength(5);
    expect(servesThmanyah('web/assets/thmanyahserifdisplay-Medium-BawbtKH-.woff2', '')).toBeNull();
    expect(servesThmanyah('web/assets/main.css', '@font-face{font-family:Thmanyah Serif Display;src:url(./thmanyahserifdisplay-Medium-BawbtKH-.woff2)}')).toBeNull();
  });

  it('lead with Plex, before any choice is painted too', () => {
    for (const name of ['--font-sans', '--font-display', '--font-chat']) expect(prop(web['theme.css']!, name)[0], name).toBe('Labib Plex');
  });

  it('draw Arabic in code with Plex, whose range is Arabic only, and Latin with JetBrains Mono', () => {
    expect(prop(web['theme.css']!, '--font-mono').slice(0, 2)).toEqual(['Labib Plex Arabic', 'JetBrains Mono Variable']);
    const faces = [...web['fonts.css']!.matchAll(/@font-face \{ font-family: 'Labib Plex Arabic';[^}]*\}/g)].map((m) => m[0]);
    expect(faces).toHaveLength(3);
    for (const face of faces) expect(face).toMatch(/unicode-range: U\+0600-06FF/);
  });

  it('offer every choice of the desktop but Thmanyah, each with its rule', () => {
    expect(DEFAULT_LABIB_FONT).toBe('thmanyah');
    expect(DEFAULT_WEB_LABIB_FONT).toBe('plex');
    expect([...WEB_LABIB_FONT_IDS].sort()).toEqual(LABIB_FONT_IDS.filter((id) => !id.startsWith('thmanyah')).sort());
    for (const id of WEB_LABIB_FONT_IDS) expect(web['fonts.css']).toContain(`html[data-labib-font="${id}"]`);
  });

  it('are refused by the build when one comes back', () => {
    expect(() => webFontsCss("a { font-family: 'Thmanyah Sans'; }")).toThrow(/Thmanyah/);
    expect(servesThmanyah('web/assets/thmanyahsans-Bold-0Nuz4xF3.woff2', '')).toBeTruthy();
    expect(servesThmanyah('web/assets/thmanyahseriftext-Bold-DBO24BpB.woff2', '')).toBeTruthy();
    expect(servesThmanyah('web/assets/main.css', '@font-face{font-family:Thmanyah Sans}')).toBeTruthy();
    expect(servesThmanyah('web/assets/main.js', 'const u="/app/web/assets/thmanyahsans-Bold.woff2"')).toBeTruthy();
    expect(servesThmanyah('web/assets/main.js', '"labib.font.thmanyah":"Thmanyah Sans"')).toBeNull();
  });
});
