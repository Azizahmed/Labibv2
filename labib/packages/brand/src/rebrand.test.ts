/**
 * labib/scripts/rebrand.mjs on the text a person sees (Jadawel 1171 #50): "an AppuBot computer" becomes "a Labib
 * computer", and JSON data (the credits) is rebranded in its values only, never its keys.
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Rebrand = { rebrandText(s: string): string; rebrandFile(path: string, bytes: Buffer): Buffer | null };
const script = fileURLToPath(new URL('../../../scripts/rebrand.mjs', import.meta.url));
const load = async (): Promise<Rebrand> => (await import(/* @vite-ignore */ script)) as Rebrand;

describe('rebrand', () => {
  it('gives Labib its article: a Labib computer, never an Labib', async () => {
    const { rebrandText } = await load();
    expect(rebrandText("'Only an AppuBot Cloud computer pairs a team member.'")).toBe("'Only a Labib Cloud computer pairs a team member.'");
    expect(rebrandText("'An AppuBot computer doesn’t lend its files this way.'")).toBe("'A Labib computer doesn’t lend its files this way.'");
    expect(rebrandText("'Kan AppuBot'")).toBe("'Kan Labib'");
    // idempotent over a file Labib also changed by hand
    expect(rebrandText("'an Labib app'")).toBe("'a Labib app'");
  });

  it('rewrites a JSON file’s values and leaves its keys', async () => {
    const { rebrandFile } = await load();
    const src = '{ "AppuBot": "How AppuBot talks", "used": "Showing your AppuBot computer\\"s screen", "url": "https://appubot.com" }';
    const out = rebrandFile('packages/chat-core/src/credits.json', Buffer.from(src))!.toString();
    expect(JSON.parse(out)).toEqual({ AppuBot: 'How Labib talks', used: 'Showing your Labib computer"s screen', url: 'https://labib.azoz.cloud' });
    // a package.json is not data: only apps/desktop's, by its own exact rules
    expect(rebrandFile('packages/x/package.json', Buffer.from('{"description": "AppuBot"}'))).toBeNull();
  });
});
