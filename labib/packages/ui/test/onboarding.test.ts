/**
 * First-run setup in Arabic: its helpers, and every string key its screens ask for. A key the window can't find shows
 * as the key itself ("labib.setup.computer.title"), so each one the setup's files name is checked against both tables.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { AR, EN, installTranslations } from '../src/i18n';
import { heldWords, iso, machinePhrase } from '../src/onboarding';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });

const RENDERER = join(__dirname, '../../../../apps/desktop/src/renderer/src/features');
/** setup's own screens, and the pieces of Settings it shows */
const FILES = [
  ...readdirSync(join(RENDERER, 'onboarding')).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => join(RENDERER, 'onboarding', f)),
  ...['providers/ProviderRow.tsx', 'computer/PermissionRows.tsx', 'cloud/CloudSignIn.tsx', 'settings/PairSignIn.tsx', 'settings/PhoneApps.tsx', 'cloud/CloudPane.tsx', 'cloud/CloudSyncStrip.tsx', 'providers/KeysDialog.tsx', 'cloud/CloudAgentLogin.tsx'].map((f) => join(RENDERER, f)),
];

describe('first-run setup in Arabic', () => {
  it('names the computer as each language does', () => {
    expect(machinePhrase('this', 'Mac', 'en')).toBe('this Mac');
    expect(machinePhrase('your', 'PC', 'en')).toBe('your PC');
    expect(machinePhrase('this', 'Mac', 'ar')).toBe('هذا الجهاز');
    expect(machinePhrase('your', 'computer', 'ar')).toBe('جهازك');
  });

  it('keeps a name or price whole inside Arabic text, and leaves English alone', () => {
    expect(iso('SAR 89', 'ar')).toBe('\u2068SAR 89\u2069');
    expect(iso('Aziz’s Cloud Computer', 'en')).toBe('Aziz’s Cloud Computer');
    expect(iso('', 'ar')).toBe('');
  });

  it('says why a cloud computer can’t be opened in Arabic, and keeps Billing’s English', () => {
    const english = { label: 'On hold', line: 'Payment failed on 3 Dec. Update your card to keep it.' };
    expect(heldWords('on-hold', english, 'en')).toBe(english);
    for (const phase of ['on-hold', 'export-only', 'suspended', 'failed', 'deleted', 'something-new']) {
      const w = heldWords(phase, english, 'ar');
      expect(w.label).toMatch(/[؀-ۿ]/);
      expect(w.line).toMatch(/[؀-ۿ]/);
    }
  });

  it('has English and Arabic for every string key its screens name', () => {
    const keys = new Set<string>();
    for (const f of FILES) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/'(labib\.(?:setup|perm|agent|agentLogin|signInRow|acct|pw|cloudPane)\.[\w.-]+)'/g)) keys.add(m[1]!);
    }
    expect(keys.size).toBeGreaterThan(100);
    // a plural key is named without its form: tn() adds _one/_other
    const has = (table: Record<string, string>, k: string) => !!table[k] || !!table[`${k}_other`];
    expect([...keys].filter((k) => !has(EN, k) || !has(AR, k))).toEqual([]);
  });

  it('leaves no English line in the dialogs setup opens to sign an agent in (keys, the sign-in, its account menu)', () => {
    // a quoted or JSX line of two or more English words; Settings' own note about the cloud's agents is Settings'
    const left: string[] = [];
    for (const f of FILES.filter((x) => /(KeysDialog|CloudAgentLogin|ProviderRow)\.tsx$/.test(x))) {
      const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/^export const CLOUD_AGENTS_NOTE.*$/m, '');
      for (const m of src.matchAll(/(['`])([A-Z][a-z’']+(?: [a-z’'${}.]+)+[^'`\n]*)\1|>\s*([A-Z][a-z]+(?: [a-z’']+)+[.!?…]?)\s*</g)) left.push(`${f.split('/').pop()}: ${m[2] ?? m[3]}`);
    }
    expect(left).toEqual([]);
  });

  it('leaves no English sentence in the setup screens', () => {
    // a JSX text node of two or more English words (a string written straight into the screen)
    const left: string[] = [];
    for (const f of FILES.filter((x) => x.includes('/onboarding/'))) {
      const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      for (const m of src.matchAll(/>\s*([A-Z][a-z]+(?: [a-z’']+)+[.!?]?)\s*</g)) left.push(`${f.split('/').pop()}: ${m[1]}`);
    }
    expect(left).toEqual([]);
  });
});
