/**
 * The card tools as an agent meets them (../src/bridge.ts). From the owner's test of 2026-12-10: an agent on Claude
 * Code read the pages and then wrote a club's news and its last result out as paragraphs, because the card tools sat
 * behind Claude Code's tool search (only their names in front of the model) while the page tools were loaded up front.
 */
import { describe, expect, it } from 'vitest';
import { CARD_EXAMPLE_CALLS, genuiTools, registerGenuiTools, type GenuiToolName } from '../src/bridge';
import { checkProps } from '../src/schema';

function registered() {
  const defs = new Map<GenuiToolName, { description: string; _meta?: Record<string, unknown> }>();
  registerGenuiTools((name, def) => { defs.set(name, def); }, async () => ({ text: 'ok' }));
  return defs;
}

describe('the card tools on the bridge', () => {
  it('are loaded up front in Claude Code, description and all, like the page tools', () => {
    const defs = registered();
    expect([...defs.keys()].sort()).toEqual(['read_component', 'show_component', 'update_component']);
    for (const [name, def] of defs) expect(def._meta?.['anthropic/alwaysLoad'], name).toBe(true);
  });

  it('say which kind answers which question, with a worked call the computer accepts', () => {
    const d = genuiTools.show_component.description;
    expect(d).toContain('A match or a result (a score, "the last match", a fixture): match');
    expect(d).toContain('News, findings, search results, products, places: cards');
    expect(d).toMatch(/takes several calls, in the order the user would read them \(the score box, then the news/);
    expect(d).toMatch(/Never the cards' content again as paragraphs or bullets/);
    // the example is in the description as the very calls, and each one passes the schema the computer checks with
    expect(CARD_EXAMPLE_CALLS.map((c) => c.component)).toEqual(['match', 'cards']);
    for (const c of CARD_EXAMPLE_CALLS) {
      expect(d).toContain(`show_component ${JSON.stringify(c)}`);
      const r = checkProps(c.component, c.props);
      expect(r.ok, JSON.stringify(r)).toBe(true);
    }
    const news = CARD_EXAMPLE_CALLS[1]!.props.items as { source?: string; date?: string; url?: string; unconfirmed?: boolean }[];
    expect(news.every((n) => n.source && n.date && n.url)).toBe(true);
    expect(news.some((n) => n.unconfirmed)).toBe(true);
  });

  it('keep names in the chat’s language and old items out of the latest news', () => {
    const d = genuiTools.show_component.description;
    expect(d).toContain('Names of clubs, people, places and competitions are written in the user\'s language, as the source page itself spells them there');
    expect(d).toContain('«الخلود»');
    expect(d).toMatch(/never a word half in Arabic letters and half in Latin ones/);
    expect(d).toMatch(/an item older than about a week goes in a second cards card titled as older news \(its date on it\), or is left out/);
    // no name in the example is half Latin: every name there is the Arabic the sources write
    for (const c of CARD_EXAMPLE_CALLS) expect(JSON.stringify(c.props).replace(/https?:\/\/[^"]+/g, '')).not.toMatch(/[؀-ۿ]ـ?[A-Za-z]|[A-Za-z][؀-ۿ]/);
  });

  it('tells agents to emit ready cards in parallel in one turn and omit club logos that Labib auto-fetches', () => {
    const d = genuiTools.show_component.description;
    expect(d).toMatch(/in parallel in the SAME turn with status "ready" directly/);
    expect(d).toMatch(/omit for clubs and Labib automatically fetches official crests/);
  });
});
