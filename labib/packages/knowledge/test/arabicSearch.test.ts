/**
 * The owner's measurement (2026-12-08): with SQLite's `unicode61` tokenizer, a search for any one of «الميزانية»،
 * «ميزانية»، «للميزانية» found 1 of 3 sentences; with the trigram tokenizer and the bare word, 3 of 3. This test runs
 * the same comparison, over more forms, for what ships (light stems over `porter unicode61`) and for trigram, and
 * prints the table the report quotes. Light stems must find every form from every form; trigram is kept as the
 * measure it is.
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { foldText, ftsQuery, indexForm } from '../src/normalize';

const SENTENCES = [
  'اعتمدت الإدارة الميزانية السنوية للمشروع.',
  'تم تخصيص ميزانية إضافية للتدريب.',
  'يرفع الطلب للميزانية العامة قبل نهاية الشهر.',
  'وبالميزانية المعتمدة نغطي الرواتب.',
  'راجعت اللجنة الميزانيات الثلاث.',
  'خفضنا تكاليف التشغيل هذا العام.', // the one sentence without the word
];
const QUERIES = ['الميزانية', 'ميزانية', 'للميزانية', 'بالميزانية', 'الميزانيات', 'ميزانيتها'];

function hits(tokenize: string, index: (s: string) => string, query: (q: string) => string | null): number[] {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE VIRTUAL TABLE t USING fts5(x, tokenize='${tokenize}')`);
  const ins = db.prepare('INSERT INTO t (rowid, x) VALUES (?, ?)');
  SENTENCES.forEach((s, i) => ins.run(i + 1, index(s)));
  const q = db.prepare('SELECT rowid FROM t WHERE t MATCH ?');
  const out = QUERIES.map((w) => {
    const m = query(w);
    return m ? q.all(m).map((r) => Number(r.rowid)).filter((id) => id <= 5).length : 0;
  });
  db.close();
  return out;
}

describe('Arabic search: light stems against trigram (5 sentences hold a form of «ميزانية»)', () => {
  const plain = hits('unicode61', (s) => s, (q) => `"${q}"`);
  // trigram over folded text, the query word as it is (the owner's "bare word"), and without its article
  const trigram = hits('trigram', foldText, (q) => `"${foldText(q)}"`);
  const trigramBare = hits('trigram', foldText, (q) => `"${foldText(q).replace(/^(وبال|بال|لل|ال)/, '')}"`);
  const light = hits('porter unicode61 remove_diacritics 2', indexForm, ftsQuery);

  it('prints the measurement', () => {
    const rows = QUERIES.map((q, i) => `| ${q} | ${plain[i]}/5 | ${trigram[i]}/5 | ${trigramBare[i]}/5 | ${light[i]}/5 |`);
    console.log(['| query | unicode61 | trigram, word as typed | trigram, article dropped | light stems (shipped) |', '|---|---|---|---|---|', ...rows].join('\n'));
  });
  it('unicode61 alone misses most forms (the owner\'s finding)', () => {
    expect(plain.every((n) => n < 5)).toBe(true);
  });
  it('light stems find all five sentences from every form', () => {
    expect(light).toEqual(QUERIES.map(() => 5));
  });
  it('light stems do at least as well as trigram on every form', () => {
    light.forEach((n, i) => expect(n).toBeGreaterThanOrEqual(Math.max(trigram[i]!, trigramBare[i]!)));
  });
  it('the sentence without the word is never found', () => {
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE VIRTUAL TABLE t USING fts5(x, tokenize='porter unicode61 remove_diacritics 2')");
    SENTENCES.forEach((s, i) => db.prepare('INSERT INTO t (rowid, x) VALUES (?, ?)').run(i + 1, indexForm(s)));
    for (const q of QUERIES) expect(db.prepare('SELECT rowid FROM t WHERE t MATCH ?').all(ftsQuery(q)!).map((r) => Number(r.rowid))).not.toContain(6);
    db.close();
  });
});

describe('English: plural s and other endings through porter', () => {
  it('budget finds budgets, policies finds policy', () => {
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE VIRTUAL TABLE t USING fts5(x, tokenize='porter unicode61 remove_diacritics 2')");
    db.prepare('INSERT INTO t (rowid, x) VALUES (1, ?)').run(indexForm('The approved budgets for all departments'));
    db.prepare('INSERT INTO t (rowid, x) VALUES (2, ?)').run(indexForm('Our leave policy and travel policies'));
    const q = (s: string) => db.prepare('SELECT rowid FROM t WHERE t MATCH ?').all(ftsQuery(s)!).map((r) => Number(r.rowid));
    expect(q('budget')).toEqual([1]);
    expect(q('Budgets')).toEqual([1]);
    expect(q('department')).toEqual([1]);
    expect(q('policy')).toEqual([2]);
    expect(q('approving')).toEqual([1]);
    db.close();
  });
  it('porter leaves Arabic stems as they are', () => {
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE VIRTUAL TABLE t USING fts5(x, tokenize='porter unicode61 remove_diacritics 2')");
    db.prepare('INSERT INTO t (rowid, x) VALUES (1, ?)').run(indexForm('الموظفين'));
    expect(db.prepare('SELECT rowid FROM t WHERE t MATCH ?').all(ftsQuery('موظف')!)).toHaveLength(1);
    db.close();
  });
});
