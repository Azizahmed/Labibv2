/**
 * The app's fonts as a browser gets them. The web version is the desktop app's own window, and its stylesheets
 * (theme.css, labib-theme.css, fonts.css) lead with Thmanyah. Its title face, Thmanyah Serif Display, is served as it is on
 * the website (the owner, 2026-12-27: Thmanyah agreed by phone, their written answer is on its way). The web build reads
 * those same files through here: Thmanyah's other faces are left out, IBM Plex Sans Arabic (the Open Font License) takes
 * their place, also for Arabic inside code, and Plex comes as woff2. The desktop's build never passes here. To take the
 * titles back to Plex: set TITLES to a pattern that matches nothing. Used by apps/desktop/vite.web.config.ts; runs in Node only.
 */
import { readFileSync } from 'node:fs';

const NOT_SERVED = /thmanyah/i;
/** the one face of Thmanyah a browser gets: by its name in a stylesheet, or its file's name */
const TITLES = /thmanyah ?serif ?display/gi;
const notServed = (text: string): boolean => NOT_SERVED.test(text.replace(TITLES, ''));
const LICENCE = 'IBMPlexSansArabic-OFL.txt';

export function webFontsCss(css: string): string {
  const out = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@font-face\s*\{[^}]*\}/g, (face) => (notServed(face) ? '' : face))
    .replace(/html\[data-labib-font="thmanyah[\w-]*"\]\s*\{[^}]*\}/g, '')
    .replace(/"Thmanyah \w+ Arabic"/g, '"Labib Plex Arabic"')
    .replace(/"Thmanyah (?!Serif Display")[\w ]+"/g, '"Labib Plex"')
    .replace(/(IBMPlexSansArabic-\w+)\.ttf'\) format\('truetype'\)/g, "$1.woff2') format('woff2')");
  if (notServed(out)) throw new Error('webFonts: a Thmanyah rule is written in a way this file does not know; the web version serves only its title face');
  return out;
}

/** What is wrong with a built file, if it is or loads a Thmanyah font other than the titles'. Its name as plain words in a script is no harm. */
export function servesThmanyah(name: string, text: string): string | null {
  if (notServed(name)) return `${name} is a Thmanyah file`;
  const rest = text.replace(TITLES, '');
  if (/\.(css|html)$/.test(name) ? NOT_SERVED.test(rest) : /@font-face[^}]*thmanyah|thmanyah[\w-]*\.(woff2?|ttf|otf)/i.test(rest)) return `${name} loads a Thmanyah font`;
  return null;
}

type Built = Record<string, { type: 'chunk'; code: string } | { type: 'asset'; source: string | Uint8Array }>;
interface Emits { emitFile(file: { type: 'asset'; name: string; source: string }): string }

/** The Vite plugin: the stylesheets above on their way in, Plex's licence beside its files, and a build that stops if another face of Thmanyah is in what it made. */
export const webFonts = (brand: string) => ({
  name: 'labib-web-fonts',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    return /\/labib\/packages\/brand\/src\/[\w-]+\.css$/.test(id.replace(/\\/g, '/').split('?')[0]!) ? { code: webFontsCss(code), map: null } : null;
  },
  generateBundle: {
    order: 'post' as const,
    handler(this: Emits, _options: unknown, bundle: Built) {
      this.emitFile({ type: 'asset', name: LICENCE, source: readFileSync(`${brand}/assets/fonts/${LICENCE}`, 'utf8') });
      const wrong = Object.entries(bundle).flatMap(([name, f]) => {
        const text = f.type === 'chunk' ? f.code : typeof f.source === 'string' ? f.source : /\.(css|js|html)$/.test(name) ? Buffer.from(f.source).toString('utf8') : '';
        return servesThmanyah(name, text) ?? [];
      });
      if (wrong.length) throw new Error(`The web version serves no Thmanyah but its title face (labib/packages/brand/src/webFonts.ts): ${wrong.join('; ')}`);
    },
  },
});
