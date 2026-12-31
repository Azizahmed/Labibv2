import { describe, expect, it } from 'vitest';
import { JADAWEL_HOW, readFromJadawel, sentToJadawel, withMade, withoutMade } from '../src';

const page = '<!doctype html>\n<html lang="ar" dir="rtl"><body>\n<div id="app"></div>\n<script>const s = "</body>"</script>\n</body>\n</html>\n';

describe('the line that names Labib and Jadawel', () => {
  it('goes at the end of the body, once, and comes off whole', () => {
    const made = withMade(page);
    expect(made.indexOf('<!--labib:made-->')).toBeGreaterThan(made.indexOf('</script>'));
    expect(made.endsWith('<!--/labib:made--></body>\n</html>\n')).toBe(true);
    expect(withMade(made)).toBe(made);
    expect(withoutMade(made)).toBe(page);
  });

  it('is added after a page with no end of its own', () => {
    const bare = '<h1>فواتير</h1><script>x("</body>")</script>';
    expect(withMade(bare).startsWith(bare)).toBe(true);
    expect(withoutMade(withMade(bare))).toBe(bare);
  });

  it('asks nothing of the network, and is whole script', () => {
    const own = withMade('<p>x</p>').slice('<p>x</p>'.length);
    expect(own.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '').replace(encodeURIComponent('http://www.w3.org/2000/svg'), '')).not.toMatch(/https?:/);
    expect(own.length).toBeLessThan(24_000);
    const script = /<script>([\s\S]*)<\/script>/.exec(own)![1]!;
    expect(() => new Function(script)).not.toThrow();
  });

  it('knows Labib’s own window by what Jadawel puts on the document', () => {
    expect(withMade('<p>x</p>')).toContain("hasAttribute('data-in-labib')");
  });

  it('leaves a page with no room left as it is', () => {
    const full = `<p>${'ف'.repeat(256 * 1024 - 20)}</p>`;
    expect(withMade(full)).toBe(full);
  });

  it('goes only on what is written, and an agent reads its own page', () => {
    expect(sentToJadawel('create_rows', { html: '<p>' })).toEqual({ html: '<p>' });
    expect(sentToJadawel('update_page_view', { view_id: 1, name: 'x' })).toEqual({ view_id: 1, name: 'x' });
    const { html } = sentToJadawel('create_page_view', { table_id: 1, html: page });
    expect(html).toContain('صُنع بلبيب وجداول');
    expect(JSON.parse(readFromJadawel('get_page_view', JSON.stringify({ view_id: 1, html, runtime_contract: 'c' })))).toEqual({ view_id: 1, html: page, runtime_contract: 'c' });
    expect(readFromJadawel('get_page_view', 'labib:made, not json')).toBe('labib:made, not json');
    expect(JADAWEL_HOW).toContain('jadawel.ui');
  });
});
