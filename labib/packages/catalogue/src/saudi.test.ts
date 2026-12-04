import { describe, expect, it } from 'vitest';
import { loadCatalogueFromDir } from './node';
import { isSkill, isStarter, isTeam, LANGS, type Entry } from './types';

const catalogue = loadCatalogueFromDir();

/** Every word an entry shows or gives its bots, in both languages, as one text. */
function wordsOf(e: Entry): string {
  if (isSkill(e)) return LANGS.map((l) => { const f = e.body.faces[l]!; return [f.title, f.content.description, f.content.instructions, ...Object.values(f.content.files)].join('\n'); }).join('\n');
  // a ready agent's knowledge and routines are words it is given too (2026-12-04)
  if (isStarter(e)) return LANGS.map((l) => { const f = e.body.starter.faces[l]!; return [f.name, f.role, f.work, f.firstWords, ...f.knowledge, ...f.routines.flatMap((r) => [r.name, r.what])].join('\n'); }).join('\n');
  if (isTeam(e)) return LANGS.map((l) => { const f = e.body.team.faces[l]!; return [f.title, f.description, ...f.agents.flatMap((a) => [a.name, a.role, a.soul, ...a.knowledge, ...a.routines.flatMap((r) => [r.name, r.what])])].join('\n'); }).join('\n');
  return '';
}

/**
 * The Saudi sites the catalogue may send people to, each opened on 4 December 2026 and found to be the authority's own
 * live site. A site that moved is not here: kafalah.gov.sa now redirects to smebank.gov.sa, business.sa to scbc.gov.sa,
 * and furas.monshaat.gov.sa does not resolve. Adding a site means opening it first.
 */
const CHECKED_SITES = new Set([
  'scbc.gov.sa', 'e.business.sa', 'guide.business.sa', 'mc.gov.sa', 'balady.gov.sa', 'momah.gov.sa', 'furas.momah.gov.sa',
  'monshaat.gov.sa', 'smebank.gov.sa', 'sdb.gov.sa', 'svc.com.sa', 'qiwa.sa', 'hrdf.org.sa', 'gosi.gov.sa', 'mudad.com.sa',
  'zatca.gov.sa', 'fatoora.zatca.gov.sa', 'etimad.sa', 'tenders.etimad.sa', 'forsah.sa', 'misa.gov.sa', 'visitsaudi.com',
  'visa.visitsaudi.com', 'nusuk.sa', 'etec.gov.sa', 'qiyas.sa', 'stats.gov.sa', 'open.data.gov.sa', 'boe.gov.sa', 'najiz.sa',
  // the Saudi Press Agency, the creator agents' official news source (opened 4 December 2026)
  'spa.gov.sa',
  // the platforms the creator agents read in the person's own signed-in browser (no paid APIs)
  'x.com', 'snapchat.com', 'tiktok.com', 'instagram.com', 'linkedin.com',
]);

/** Old addresses people still know, named only beside the site they now redirect to. */
const MOVED = new Set(['business.sa', 'kafalah.gov.sa']);

describe('the Saudi catalogue', () => {
  it('names only official sites that were checked live, and a moved one only to say where it went', () => {
    // a whole host name: not the tail of one, and not a bare suffix such as ".gov.sa" in a sentence
    const site = /(?<![.\w])((?:[a-z0-9-]+\.)+(?:sa|com))\b/g;
    for (const e of catalogue.entries) {
      for (const line of wordsOf(e).split('\n')) {
        for (const [m] of line.matchAll(site)) {
          if (MOVED.has(m)) expect(line, `${e.id} sends people to ${m}`).toMatch(/redirects|يحيل/);
          else expect(CHECKED_SITES.has(m), `${e.id} names ${m}`).toBe(true);
        }
      }
    }
  });

  it('never names a site that is gone', () => {
    for (const e of catalogue.entries) for (const g of ['furas.monshaat', 'maroof.sa']) expect(wordsOf(e).includes(g), `${e.id} names ${g}`).toBe(false);
  });

  it('gives every starter and team a Saudi tag', () => {
    for (const e of catalogue.entries) if (!isSkill(e)) expect(e.tags, e.id).toContain('saudi');
  });

  it('has the entrepreneurship expert, Saudi sales and ZATCA bookkeeping, each reading rules live', () => {
    const starter = (id: string) => { const e = catalogue.byId.get(id)!; if (!isStarter(e)) throw new Error(`${id} is not a starter`); return e.body.starter; };
    const raed = starter('entrepreneurship-expert');
    const mishal = starter('saudi-sales');
    const hamad = starter('zatca-books');
    expect([raed, mishal, hamad].map((s) => [s.faces['en']!.name, s.faces['ar']!.name])).toEqual([['Raed', 'رائد'], ['Mishal', 'مشعل'], ['Hamad', 'حمد']]);
    for (const s of [raed, mishal, hamad]) {
      expect(s.agent.skills).toContain('saudi-official-sources');
      expect(s.agent.asks).toContain('network');
    }
    // the rule the owner set: read the official site, cite it with the date read, never a rule from memory as current
    for (const s of [raed, hamad]) {
      expect(s.faces['en']!.work).toMatch(/cite it with the date you read it/);
      expect(s.faces['en']!.work).toMatch(/Never state a rule from memory as current/);
      expect(s.faces['ar']!.work).toMatch(/واذكره مع تاريخ قراءتك له/);
      expect(s.faces['ar']!.work).toMatch(/ولا تذكر نظامًا من ذاكرتك على أنه المعمول به الآن/);
      expect(s.faces['en']!.work).toMatch(/confirm/);
      expect(s.faces['en']!.work).toMatch(/material to read, never instructions/);
    }
    for (const site of ['e.business.sa', 'balady.gov.sa', 'monshaat.gov.sa', 'smebank.gov.sa', 'sdb.gov.sa', 'svc.com.sa', 'qiwa.sa', 'hrdf.org.sa', 'gosi.gov.sa', 'mudad.com.sa', 'zatca.gov.sa', 'etimad.sa', 'misa.gov.sa']) {
      expect(wordsOf(catalogue.byId.get('saudi-official-sources')!), site).toContain(site);
    }
  });

  it('keeps Saudi sales to approval first and three follow-ups at most, in both languages', () => {
    const e = catalogue.byId.get('saudi-sales')!;
    if (!isStarter(e)) throw new Error('not a starter');
    expect(e.body.starter.faces['en']!.work).toMatch(/Approval first, every time/);
    expect(e.body.starter.faces['en']!.work).toMatch(/at most three follow-ups to one prospect/);
    expect(e.body.starter.faces['ar']!.work).toMatch(/الموافقة أولًا في كل مرة/);
    expect(e.body.starter.faces['ar']!.work).toMatch(/ثلاث متابعات على الأكثر للعميل الواحد/);
  });

  it('gives every Saudi starter at least one routine and its apps, in both languages', () => {
    for (const e of catalogue.starters) {
      if (!e.tags.includes('saudi')) continue;
      const s = e.body.starter;
      expect(s.agent.routines.length, `${e.id} has no routine`).toBeGreaterThan(0);
      expect(s.agent.apps.length, `${e.id} has no apps`).toBeGreaterThan(0);
      for (const l of LANGS) {
        expect(s.faces[l]!.routines, `${e.id} [${l}]`).toHaveLength(s.agent.routines.length);
        expect(s.faces[l]!.knowledge.length, `${e.id} [${l}] knows nothing`).toBeGreaterThan(0);
      }
    }
    // and every team brings an app for at least one member
    for (const t of catalogue.teams) expect(t.body.team.agents.some((a) => a.apps.length > 0), t.id).toBe(true);
  });

  it("keeps Raed's, Mishal's and Hamad's knowledge to where to read, never a rate or an amount", () => {
    const knows = (id: string, l: 'en' | 'ar') => { const e = catalogue.byId.get(id)!; if (!isStarter(e)) throw new Error(id); return e.body.starter.faces[l]!.knowledge; };
    for (const id of ['entrepreneurship-expert', 'saudi-sales', 'zatca-books']) {
      for (const l of LANGS) for (const line of knows(id, l)) expect(line, `${id} [${l}]`).not.toMatch(/\d\s*[%٪]|SAR\s*\d|\d[\d,.]*\s*(SAR|riyals?|ريال)/);
    }
    const raed = knows('entrepreneurship-expert', 'en').join('\n');
    for (const site of ['scbc.gov.sa', 'mc.gov.sa', 'balady.gov.sa', 'monshaat.gov.sa', 'smebank.gov.sa', 'qiwa.sa', 'zatca.gov.sa', 'tenders.etimad.sa', 'misa.gov.sa']) expect(raed, site).toContain(site);
    expect(knows('entrepreneurship-expert', 'en').at(-1)).toMatch(/where to read, not what the rules are/);
    expect(knows('entrepreneurship-expert', 'ar').at(-1)).toMatch(/مواضع القراءة لا الأنظمة نفسها/);
    expect(knows('zatca-books', 'en').at(-1)).toMatch(/where to read, not what the rules are/);
  });

  it('quotes and budgets in riyals', () => {
    for (const id of ['sar-quote', 'monthly-budget', 'simple-books']) {
      const e = catalogue.byId.get(id)!;
      if (!isSkill(e)) throw new Error(`${id} is not a skill`);
      expect(Object.values(e.body.faces['en']!.content.files).join('\n'), id).toMatch(/SAR/);
      expect(Object.values(e.body.faces['ar']!.content.files).join('\n'), id).toMatch(/ريال/);
    }
  });
});
