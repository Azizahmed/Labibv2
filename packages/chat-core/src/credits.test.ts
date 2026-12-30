import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CREDITS, creditByline, creditGroups, creditLinkText, modelCredits } from './credits';
import { ORIGIN, ORIGIN_LICENSE, ORIGIN_NOTICE } from './origin';

describe('credits', () => {
  it('names everyone once, in plain words, with addresses that open', () => {
    const names = CREDITS.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const c of CREDITS) {
      expect(c.used.length, c.name).toBeGreaterThan(8);
      expect(`${c.name} ${c.used}`, c.name).not.toMatch(/—/);
      if (c.url) expect(c.url, c.name).toMatch(/^https:\/\//);
      // ported code says under which licence, and an MIT one whose copyright it is
      if (c.kind === 'code' && c.license === 'MIT') expect(c.holders?.length, c.name).toBeGreaterThan(0);
    }
  });

  it('lists only what is in the apps, never a product that was merely studied', () => {
    expect(CREDITS.every((c) => ['code', 'asset', 'service'].includes(c.kind))).toBe(true);
    for (const name of ['OpenBot', 'Grok Bot', 'ChatGPT', 'Amphetamine']) expect(CREDITS.some((c) => c.name === name), name).toBe(false);
  });

  // LABIB: 10b (2026-12-28): fonts nothing draws with any more, and the speech models that were taken out
  it('names the fonts in use, and no font or speech model Labib no longer has', () => {
    for (const name of ['Thmanyah', 'IBM Plex Sans Arabic', 'Noto Naskh Arabic', 'Barlow Condensed', 'Caveat', 'Geist', 'JetBrains Mono']) expect(CREDITS.find((c) => c.name === name)?.kind, name).toBe('asset');
    for (const name of ['Instrument Sans', 'Inter']) expect(CREDITS.some((c) => c.name === name), name).toBe(false);
    expect(modelCredits().map((m) => m.name)).toEqual(['TinyASR', 'Cohere Transcribe 2 Nano']);
  });

  it('carries the ports the source names', () => {
    for (const name of ['Synara', 'T3 Code', 'Akeru Bot', 'MonoCode', 'shadcn/ui', 'Silero VAD', 'Rare UI']) {
      expect(CREDITS.find((c) => c.name === name)?.kind, name).toBe('code');
    }
    // Rare UI's licence asks for a credit with a link people can find
    expect(CREDITS.find((c) => c.name === 'Rare UI')?.url).toBe('https://rareui.com');
  });

  it('groups them for the page, the models from the voice list', () => {
    const groups = creditGroups();
    expect(groups.map((g) => g.title)).toEqual(['Started from', 'Built on', 'Runs on', 'Fonts and icons', 'Speech models']);
    expect(groups.flatMap((g) => g.credits).length).toBe(1 + CREDITS.length + modelCredits().length);
    expect(modelCredits().every((m) => m.by && m.license && m.url)).toBe(true);
  });

  it('words a credit’s small lines', () => {
    expect(creditByline({ kind: 'code', name: 'x', used: '', by: 'Nick', license: 'MIT' })).toBe('Nick · MIT');
    expect(creditByline({ kind: 'service', name: 'x', used: '' })).toBe('');
    expect(creditLinkText('https://www.sarvam.ai/')).toBe('sarvam.ai');
    expect(creditLinkText('https://github.com/hardbeat920/monocode')).toBe('github.com/hardbeat920/monocode');
  });

  // LABIB: the project Labib started from (wave 5 #8), credited first, with its licence and notice as the licence asks
  describe('the project Labib started from', () => {
    const root = join(__dirname, '..', '..', '..');

    it('is credited first, as AppuBot by Sarthak Gupta under the Apache License 2.0, linked to its source', () => {
      const first = creditGroups()[0]!;
      expect(first.kind).toBe('origin');
      expect(first.credits).toEqual([ORIGIN]);
      expect(ORIGIN).toMatchObject({ name: 'AppuBot', by: 'Sarthak Gupta', license: 'Apache-2.0', url: 'https://github.com/sarthakguptadev/AppuBot' });
      expect(creditByline(ORIGIN)).toBe('Sarthak Gupta · Apache-2.0');
      // the NOTICE file's own attribution: based on its code, not made, sponsored or approved by its maker
      expect(ORIGIN.used).toMatch(/^The project Labib started from\. /);
      expect(ORIGIN.used).toContain('not made, sponsored or approved by AppuBot’s maker');
      // only one credit names it, and nothing else in the list does
      expect(CREDITS.some((c) => /appubot/i.test(`${c.name} ${c.used}`))).toBe(false);
    });

    it('carries the repository’s own NOTICE and LICENSE, word for word', () => {
      expect(ORIGIN_NOTICE).toBe(readFileSync(join(root, 'NOTICE'), 'utf8'));
      expect(ORIGIN_LICENSE).toBe(readFileSync(join(root, 'LICENSE'), 'utf8'));
      expect(ORIGIN_NOTICE).toMatch(/^AppuBot\nCopyright 2026 Sarthak Gupta/);
      expect(ORIGIN_LICENSE).toContain('Apache License\n                           Version 2.0, January 2004');
    });
  });
});
