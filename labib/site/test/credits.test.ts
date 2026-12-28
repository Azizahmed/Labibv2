// The licences page shows the list the app and its notices file use (lib/credits.ts), whole, in both languages.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { creditGroups } from '@appubot/chat-core/credits';
import { ORIGIN_LICENSE, ORIGIN_NOTICE, readCredits } from '../lib/credits';

test('every credit is there, the project Labib started from first', () => {
  const names = (groups: { credits: { name: string }[] }[]) => groups.flatMap((g) => g.credits.map((c) => c.name));
  for (const lang of ['ar', 'en'] as const) {
    assert.deepEqual(names(readCredits(lang)), names(creditGroups()));
    assert.equal(readCredits(lang)[0]!.kind, 'origin');
  }
  assert.match(ORIGIN_NOTICE, /Copyright 2026 Sarthak Gupta/);
  assert.match(ORIGIN_LICENSE, /END OF TERMS AND CONDITIONS/);
});

test('Rare UI has the visible link its licence asks for', () => {
  assert.equal(readCredits('ar').flatMap((g) => g.credits).find((c) => c.name === 'Rare UI')?.url, 'https://rareui.com');
});

test('in Arabic each credit says in Arabic what it is used for', () => {
  for (const g of readCredits('ar')) {
    assert.match(g.title + g.line, /[\u0600-\u06FF]/);
    assert.deepEqual(g.credits.filter((c) => c.en).map((c) => c.name), []);
  }
});
