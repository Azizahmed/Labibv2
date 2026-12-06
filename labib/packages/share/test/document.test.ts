/**
 * The public document's own parts: where the look and the noindex go in a page that has no <head> (a <header> is not
 * one), and how the card says which page it shares.
 */
import { describe, expect, it } from 'vitest';
import { pagePreview, publicDocument } from '../src/document';

const HEAD_START = '<meta charset="utf-8">';

describe('publicDocument', () => {
  it('puts its head in a page without <head>, never inside a <header>', () => {
    const page = '<header class="top"><h1>Spending</h1></header><p>Rent</p>';
    const out = publicDocument(page, 'Spending', 'en');
    expect(out.startsWith(`<!doctype html><html><head>${HEAD_START}`)).toBe(true);
    expect(out).toContain('<header class="top"><h1>Spending</h1></header>');
    expect(out).not.toMatch(/<header[^>]*><meta/);
    expect(out).toContain('<title>Spending</title>');
  });

  it('a page with <html> but no <head> gets one right after <html>, even with a <header> first in its body', () => {
    const out = publicDocument('<html lang="ar"><body><header><h1>الميزانية</h1></header></body></html>', 'الميزانية', 'ar');
    expect(out.startsWith(`<html lang="ar"><head>${HEAD_START}`)).toBe(true);
    expect(out).toContain('<header><h1>الميزانية</h1></header>');
    expect(out.match(/<meta charset/g)).toHaveLength(1);
  });

  it('a page with its own <head> keeps it, the look first inside it', () => {
    const out = publicDocument('<!doctype html><html><head lang="en"><title>Mine</title></head><body><header>x</header></body></html>', 'T', 'en');
    expect(out).toContain(`<head lang="en">${HEAD_START}`);
    expect(out).not.toContain('<title>T</title>');
    expect(out).toContain('<header>x</header>');
  });
});

describe('pagePreview (the card says which page)', () => {
  it('is the first heading, as text', () => {
    expect(pagePreview('<style>h1{color:red}</style><h2 class="a">Q3 <em>sales</em> &amp; costs</h2><h1>Later</h1>')).toBe('Q3 sales & costs');
  });

  it('else the title, else the first words; nothing from scripts, styles or pictures', () => {
    expect(pagePreview('<html><head><title>Trip plan</title></head><body><p>Day one</p></body></html>')).toBe('Trip plan');
    expect(pagePreview('<script>var x = "<h1>no</h1>";</script><svg><text>chart</text></svg><p>  Day&nbsp;one:   AlUla </p>')).toBe('Day one: AlUla');
    expect(pagePreview('<div></div>')).toBe('');
  });

  it('is at most 80 characters, and carries no direction marks of the page\'s own', () => {
    const long = pagePreview(`<h1>${'word '.repeat(40)}</h1>`);
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith('…')).toBe(true);
    expect(pagePreview('<h1>‮evil‬ name</h1>')).toBe('evil name');
  });
});
