/**
 * English names joined in an Arabic line (owner, 2026-12-07): each name is isolated (FSI … PDI), so «Labib وLedger»
 * keeps its order and its و beside the right name, wherever a list of names is said.
 */
import { describe, expect, it } from 'vitest';
import { noticeWords } from '../src/chatWords/notices';
import { facesOf } from '../src/accounts/model';

const FSI = '⁨', PDI = '⁩';

describe('names joined in Arabic', () => {
  it('isolates each routine name in the paused-routines notice', () => {
    const body = 'A routine didn’t run while your Labib computer was paused: “Daily digest”, “Weekly report”. It runs again on schedule from now.';
    const said = noticeWords({ title: 'Labib', body }, 'ar').body;
    expect(said).toContain(`«${FSI}Daily digest${PDI}»، «${FSI}Weekly report${PDI}»`);
  });

  it('isolates each bot named on an account', () => {
    const bots = [{ id: 'a', name: 'Labib' }, { id: 'b', name: 'Ledger' }];
    expect(facesOf({ usedBy: ['a', 'b'] }, bots).names).toBe(`${FSI}Labib${PDI}، ${FSI}Ledger${PDI}`);
  });
});
