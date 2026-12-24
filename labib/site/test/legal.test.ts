// docs/legal/*.md: each has an Arabic and an English part, and the only gaps left are the owner's company details.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DOCS = join(import.meta.dirname, '..', '..', '..', 'docs', 'legal');
const NAMES = ['terms', 'privacy', 'refunds', 'acceptable-use'];
const OWNER = new Set(['الاسم النظامي للمنشأة', 'رقم السجل التجاري', 'الرقم الضريبي', 'العنوان الوطني', 'legal entity name', 'CR number', 'VAT number', 'address']);

// the same rule lib/legal.ts splits by
function split(source: string) {
  const text = source.replace(/<!--[\s\S]*?-->/g, '').trim();
  const m = /^-{3,}\s*\n+(?=# .*\(English\)\s*$)/m.exec(text);
  assert.ok(m, 'no "---" then "# … (English)"');
  return { ar: text.slice(0, m.index), en: text.slice(m.index + m[0].length) };
}

for (const name of NAMES) {
  const source = readFileSync(join(DOCS, `${name}.md`), 'utf8');
  test(`${name}: an Arabic part and an English part, each in its own language`, () => {
    const { ar, en } = split(source);
    assert.match(ar, /^# [\u0600-\u06FF]/m);
    assert.ok((ar.match(/[\u0600-\u06FF]/g) ?? []).length > 300, 'the Arabic part is too short');
    assert.ok((en.match(/[A-Za-z]/g) ?? []).length > 800, 'the English part is too short');
    assert.doesNotMatch(en, /[\u0600-\u06FF]/, 'Arabic inside the English part');
  });
  test(`${name}: the same sections in both languages`, () => {
    const { ar, en } = split(source);
    assert.equal((ar.match(/^## /gm) ?? []).length, (en.match(/^## /gm) ?? []).length);
  });
  test(`${name}: only the owner's company details are left to fill, and support is support@labib.bot`, () => {
    const gaps = [...source.replace(/<!--[\s\S]*?-->/g, '').matchAll(/\[([^\]\n]*)\](?!\()/g)].map((m) => m[1]!);
    for (const g of gaps) assert.ok(OWNER.has(g), `unexpected placeholder [${g}]`);
    assert.doesNotMatch(source, /\[\s*\]|البريد الرسمي|official email|واتساب الأعمال/);
    assert.match(source, /support@labib\.bot/);
  });
  test(`${name}: Latin digits, and a note for the lawyer at the top`, () => {
    assert.doesNotMatch(source, /[\u0660-\u0669\u06F0-\u06F9]/);
    assert.match(source, /^<!--[\s\S]*lawyer[\s\S]*?-->/);
  });
}

test('privacy names where data lives and who processes it', () => {
  const source = readFileSync(join(DOCS, 'privacy.md'), 'utf8');
  for (const word of ['Hostinger', 'CranL', 'SNDR', 'EdfaPay', 'Google', 'Telegram', 'Hugging Face', 'labib_web', 'six months', 'ستة أشهر']) assert.ok(source.includes(word), `privacy lacks ${word}`);
  // what labib/server does (services/deletion.ts, cleanup.ts)
  const { ar, en } = split(source);
  assert.match(en, /14 days after you ask[^\n]*within 30 days/);
  assert.match(ar, /بعد 14 يوما من طلبك[^\n]*خلال 30 يوما/);
  assert.match(en, /access log\*\*: 12 months at most/);
  assert.match(ar, /سجل الوصول إلى الكمبيوتر السحابي\*\*: 12 شهرا على الأكثر/);
  assert.doesNotMatch(ar, /[\u064B-\u064D]/, 'tanween marks');
  assert.doesNotMatch(source, /access log[^\n]*90|سجل الوصول[^\n]*90|SMS/, 'an access-log period the server does not enforce, or SMS codes');
});

test('VAT invoices come from EdfaPay', () => {
  for (const name of ['terms', 'refunds']) assert.match(readFileSync(join(DOCS, `${name}.md`), 'utf8'), /VAT invoices and receipts are issued by the payment gateway, EdfaPay/);
});
