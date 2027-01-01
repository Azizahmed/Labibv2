// Checks the built site in out/ (run `pnpm build` first, then `pnpm check`): every page in both languages with the
// right lang/dir, a title, a description and its alternates; every internal link and #anchor resolves; nothing is
// loaded from another site; downloads are the Windows installer, the two Mac files, the two Linux files and the APK only; Latin digits; nothing left of the old site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const OUT = join(import.meta.dirname, '..', 'out');
const PAGES = ['/', '/pricing/', '/download/', '/account/', '/admin/', '/legal/terms/', '/legal/privacy/', '/legal/refunds/', '/legal/acceptable-use/', '/licences/', '/help/', '/status/', '/contact/',
  ...readdirSync(join(import.meta.dirname, '../../packages/catalogue/data/teams')).map((f) => `/teams/${f.replace(/\.md$/, '')}/`)];
const ALL = [...PAGES.map((p) => ({ lang: 'ar', path: p })), ...PAGES.map((p) => ({ lang: 'en', path: p === '/' ? '/en/' : `/en${p}` }))];
const ALLOWED_EXTERNAL = [
  'https://github.com/Azizahmed/labib-releases/releases/latest/download/Labib-Setup-x64.exe',
  'https://github.com/Azizahmed/labib-releases/releases/latest/download/Labib-arm64-v8a.apk',
  'https://github.com/Azizahmed/labib-releases/releases/latest/download/Labib-x86_64.AppImage',
  'https://github.com/Azizahmed/labib-releases/releases/latest/download/labib_amd64.deb',
  'https://github.com/Azizahmed/labib-releases/releases/latest/download/Labib-arm64.dmg',
  'https://github.com/Azizahmed/labib-releases/releases/latest/download/Labib-x64.dmg',
  'https://run.labib.bot/app',
  'mailto:support@labib.bot',
];

/** the licences page alone links to the projects it names (test/credits.test.ts holds the page to the list) */
const CREDITED = ['credits.json', 'origin.ts'].map((f) => readFileSync(join(import.meta.dirname, '../../../packages/chat-core/src', f), 'utf8')).join('')
  + readFileSync(join(import.meta.dirname, '../../../packages/protocol/src/voiceModels.ts'), 'utf8');
/** a team's page opens the app on that team, and on no other */
const opensTeam = (path, href) => href === `labib://hire?team=${/teams\/([a-z0-9-]+)\//.exec(path)?.[1]}`;
const allowed = (path, href) => ALLOWED_EXTERNAL.includes(href) || opensTeam(path, href) || (/(^|\/)licences\//.test(path) && ['\'', '"'].some((q) => CREDITED.includes(q + href + q)));

const fileFor = (path) => {
  const clean = decodeURI(path.split('#')[0].split('?')[0]);
  const direct = join(OUT, clean);
  if (clean.endsWith('/')) return join(direct, 'index.html');
  return direct;
};
const html = (path) => readFileSync(fileFor(path), 'utf8');
const attrs = (doc, re) => [...doc.matchAll(re)].map((m) => m[1].replace(/&amp;/g, '&'));

function walk(dir) {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
}

test('the build exists', () => assert.ok(existsSync(join(OUT, 'index.html')), 'run `pnpm build` first'));

for (const { lang, path } of ALL) {
  test(`${path}: lang, direction, title, description, alternates`, () => {
    const doc = html(path);
    assert.match(doc, new RegExp(`<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"`));
    const title = /<title>([^<]+)<\/title>/.exec(doc)?.[1] ?? '';
    assert.ok(title.length > 5, 'no title');
    assert.match(doc, /<meta name="description" content="[^"]{20,}"/);
    assert.match(doc, /<meta name="viewport" content="width=device-width, initial-scale=1"/);
    assert.match(doc, /<link rel="canonical" href="https:\/\/labib\.bot\//);
    assert.match(doc, /<link rel="alternate" hrefLang="ar"/);
    assert.match(doc, /<link rel="alternate" hrefLang="en"/);
    assert.equal((doc.match(/<h1[ >]/g) ?? []).length, 1, 'one h1');
    if (lang === 'ar') assert.match(title, /[\u0600-\u06FF]/, 'an Arabic title');
  });

  test(`${path}: every internal link and anchor resolves`, () => {
    const doc = html(path);
    for (const href of attrs(doc, /<a [^>]*href="([^"]+)"/g)) {
      if (/^(https?:|mailto:|labib:)/.test(href)) {
        assert.ok(allowed(path, href), `unexpected external link ${href}`);
        continue;
      }
      const [target, hash] = href.split('#');
      const page = target === '' ? path : target;
      assert.ok(page.startsWith('/'), `relative link ${href}`);
      assert.ok(existsSync(fileFor(page)), `${href} has no file`);
      // (the account page's sections are opened by its script, by the name after the #)
      if (hash && !(/\/account\/$/.test(page) && ['plan', 'billing', 'support', 'profile'].includes(hash))) assert.match(html(page), new RegExp(`id="${hash}"`), `${href}: no #${hash}`);
    }
  });

  test(`${path}: Latin digits, and the language switch leads to the same page`, () => {
    const doc = html(path);
    const text = doc.replace(/<script[\s\S]*?<\/script>/g, '');
    assert.doesNotMatch(text, /[\u0660-\u0669\u06F0-\u06F9]/);
    const other = lang === 'ar' ? (path === '/' ? '/en/' : `/en${path}`) : path.replace(/^\/en/, '') || '/';
    assert.ok(attrs(doc, /<a class="lang" href="([^"]+)"/g).includes(other), `no switch to ${other}`);
  });
}

test('the legal pages are linked from every page footer, in the page language', () => {
  for (const { lang, path } of ALL) {
    const links = attrs(html(path), /<a [^>]*href="([^"]+)"/g);
    for (const d of ['terms', 'privacy', 'refunds', 'acceptable-use']) assert.ok(links.includes(`${lang === 'ar' ? '' : '/en'}/legal/${d}/`), `${path} lacks ${d}`);
  }
});

test('the download page offers Windows, Mac, Linux and Android, and says how to open Labib on a Mac the first time', () => {
  for (const path of ['/download/', '/en/download/']) {
    const doc = html(path);
    for (const file of ALLOWED_EXTERNAL.slice(0, 6)) assert.ok(doc.includes(file), `${path} lacks ${file}`);
    assert.match(doc, /Open Anyway/);
  }
  for (const f of walk(OUT).filter((f) => f.endsWith('.html'))) assert.doesNotMatch(readFileSync(f, 'utf8'), /\.msi/i, relative(OUT, f));
});

test('legal pages: the owner fields are marked, the rest is filled', () => {
  const doc = html('/en/legal/terms/');
  assert.match(doc, /<mark class="todo">\[CR number\]<\/mark>/);
  assert.match(html('/legal/terms/'), /<mark class="todo">\[رقم السجل التجاري\]<\/mark>/);
  assert.match(html('/en/legal/refunds/'), /Refund and Cancellation Policy/);
  const article = /<article[\s\S]*?<\/article>/.exec(html('/en/legal/refunds/').replace(/<script[\s\S]*?<\/script>/g, ''))[0];
  assert.doesNotMatch(article, /[\u0600-\u06FF]/, 'the English refunds page has Arabic text');
});

test('nothing is loaded from another site, and no cookies or trackers', () => {
  for (const f of walk(OUT).filter((f) => /\.(html|css|js)$/.test(f))) {
    const s = readFileSync(f, 'utf8');
    const name = relative(OUT, f).replaceAll('\\', '/');
    if (f.endsWith('.html')) {
      for (const src of attrs(s, /\s(?:src|href)="(https?:[^"]+)"/g)) {
        const ok = allowed(name, src) || src.startsWith('https://labib.bot/');
        assert.ok(ok, `${name} loads ${src}`);
      }
    }
    if (f.endsWith('.css')) assert.doesNotMatch(s, /url\(\s*['"]?https?:/, `${name} loads a remote file`);
    assert.doesNotMatch(s, /googletagmanager|google-analytics|gtag\(|plausible|posthog|segment\.io|hotjar|fonts\.googleapis|fonts\.gstatic/i, name);
  }
});

test('the font is Thmanyah, and every font file the pages name is there', () => {
  // the font's rules are in each page's head (components/Root.tsx)
  const css = [...walk(OUT).filter((f) => f.endsWith('.css')).map((f) => readFileSync(f, 'utf8')), html('/')].join('');
  const files = [...new Set(attrs(css, /url\(["']?(\/brand\/[^"')]+)["']?\)/g))];
  assert.equal(files.length, 6);
  for (const file of files) {
    assert.match(file, /^\/brand\/thmanyahserif(display|text)-\w+\.woff2$/);
    assert.ok(existsSync(join(OUT, file)), `${file} is missing`);
  }
  // no other cut of the font, and nothing of the earlier one, is served
  assert.deepEqual(walk(OUT).filter((f) => /\.(woff2?|ttf|otf)$/.test(f) && f.includes('brand')).length, 6);
});

test('nothing left of the earlier site', () => {
  for (const f of walk(OUT).filter((f) => /\.(html|txt)$/.test(f))) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /R2bot|Fluffy|GPUI|Rust \+|Bricolage/i, relative(OUT, f));
  }
});

test('the old trial address is nowhere: canonical links, the sitemap and the pages say labib.bot', () => {
  for (const f of walk(OUT).filter((f) => /\.(html|txt|xml|js)$/.test(f))) assert.doesNotMatch(readFileSync(f, 'utf8'), /labib\.azoz\.cloud/, relative(OUT, f));
});

test('the licences page is in every footer, with AppuBot’s notice and licence in full and a link to Rare UI', () => {
  for (const { lang, path } of ALL) assert.ok(attrs(html(path), /<a [^>]*href="([^"]+)"/g).includes(`${lang === 'ar' ? '' : '/en'}/licences/`), path);
  for (const path of ['/licences/', '/en/licences/']) {
    const doc = html(path);
    assert.match(doc, /<a href="https:\/\/rareui\.com"/);
    assert.match(doc, /<pre lang="en" dir="ltr"[^>]*>AppuBot\nCopyright 2026 Sarthak Gupta/);
    assert.match(doc, /END OF TERMS AND CONDITIONS/);
  }
});

test('every page opens light: the look is set before the page, and only a reader’s own choice makes it dark', () => {
  for (const { path } of ALL) {
    const doc = html(path);
    assert.ok(doc.indexOf('labib:look') < doc.indexOf('<body'), path);
    assert.equal((doc.match(/<meta name="theme-color" content="#ffffff"\/>/g) ?? []).length, 1, path);
    // the head and the site's own CSS: the body's data also carries Next's built-in error page, which is never shown
    const css = [...doc.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => readFileSync(join(OUT, m[1]), 'utf8'));
    assert.ok(css.length > 0, path);
    for (const text of [doc.slice(0, doc.indexOf('<body')), ...css]) assert.doesNotMatch(text, /prefers-color-scheme/, path);
  }
});

test('one 404 page', () => {
  const doc = readFileSync(join(OUT, '404.html'), 'utf8');
  assert.match(doc, /<html lang="ar" dir="rtl"/);
  assert.match(doc, /lang="en" dir="ltr"/);
});

test('no link to a store, and no word that the whole Labib moves to the cloud', () => {
  for (const f of walk(OUT).filter((f) => /\.(html|txt|js)$/.test(f))) {
    const s = readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /apps\.apple\.com|play\.google\.com|chromewebstore|chrome\.google\.com/, relative(OUT, f));
    if (f.endsWith('.html')) assert.doesNotMatch(s, /whole Labib|لبيب كله/i, relative(OUT, f));
  }
});

test('the pages are readable without a script: the words, every plan and price, the agents’ faces', () => {
  for (const [path, words] of [['/', ['وكلاء ذكاء اصطناعي للعمل', 'الفريق المؤسس', 'رائد']], ['/en/', ['AI agents for work', 'Founding team', 'Raed']], ['/pricing/', ['89', '199', '299', '409', '890', 'مقترحة']], ['/en/pricing/', ['Starter', 'Scale', '4,090', 'Recommended']]]) {
    const text = html(path).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
    for (const w of words) assert.ok(text.includes(w), `${path} lacks ${w}`);
  }
});

test('a team’s page says everything about it without a script, and the front page leads to every team', () => {
  const teams = PAGES.filter((p) => p.startsWith('/teams/'));
  assert.ok(teams.length >= 15);
  for (const [pre, words] of [['', ['توظيف الفريق', 'رائد', 'المهارات', 'قراءة عقد', 'أسبوع المؤسس', 'كل يوم الأحد الساعة 08:00', 'Google Calendar']], ['/en', ['Hire the team', 'Raed', 'Skills', 'Read a contract', 'Every Sunday at 08:00']]]) {
    const home = attrs(html(`${pre}/`), /<a [^>]*href="([^"]+)"/g);
    for (const p of teams) {
      assert.ok(home.includes(pre + p), `${pre}/ has no link to ${p}`);
      assert.ok(attrs(html(pre + p), /<a [^>]*href="([^"]+)"/g).some((h) => opensTeam(p, h)), `${pre + p} has no hire link`);
    }
    const text = html(`${pre}/teams/founding-team/`).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
    for (const w of words) assert.ok(text.includes(w), `${pre}/teams/founding-team/ lacks ${w}`);
  }
});

// the host's cache and browsers keep a face for a week: a changed drawing needs a new address
test('each face’s address carries the mark of its own drawing', () => {
  for (const path of ['/', '/en/', '/pricing/', '/download/']) {
    const faces = attrs(html(path), /<img [^>]*src="([^"]+)"/g).filter((s) => s.startsWith('/faces/'));
    assert.ok(faces.length, path);
    for (const src of faces) assert.equal(src.split('?v=')[1], createHash('sha256').update(readFileSync(fileFor(src))).digest('hex').slice(0, 8), src);
  }
  for (const src of attrs(html('/'), /<img [^>]*src="([^"]+)"/g)) assert.ok(existsSync(fileFor(src)), `${src} is missing`);
});

test('the home example hides its script-only buttons without a script', () => {
  for (const path of ['/', '/en/']) {
    const doc = html(path);
    const acts = [...doc.matchAll(/<button[^>]*\bdata-act="[^"]+"[^>]*>/g)].map((m) => m[0]);
    assert.ok(acts.length >= 3, `${path} has no example buttons to check`);
    for (const button of acts) assert.match(button, /\bclass="[^"]*\bneeds-js\b/, `${path}: ${button}`);
  }
});

test('the sections the old pages linked to are still there', () => {
  for (const path of ['/', '/en/']) for (const id of ['top', 'features', 'teams', 'office', 'phone', 'where', 'faq']) assert.match(html(path), new RegExp(`id="${id}"`), `${path}#${id}`);
});

test('the social picture, the sitemap and robots.txt', () => {
  for (const { lang, path } of ALL) {
    const image = /<meta property="og:image" content="https:\/\/labib\.bot(\/[^"]+)"/.exec(html(path))?.[1];
    assert.equal(image, `/social/${lang}.png`, path);
    assert.ok(existsSync(join(OUT, image)));
  }
  const map = readFileSync(join(OUT, 'sitemap.xml'), 'utf8');
  for (const { path } of ALL) assert.equal(map.includes(`<loc>https://labib.bot${path}</loc>`), !/account|admin/.test(path), path);
  assert.match(readFileSync(join(OUT, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/labib\.bot\/sitemap\.xml/);
});
