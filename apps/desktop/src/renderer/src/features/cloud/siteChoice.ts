/**
 * The website's pricing page opens the web version on the plans a person was reading, for the people counted there:
 * `/app/?plans=business&people=5&billing=yearly`. Kept as the page opens, like a choice made in the app (cloudAccount.ts
 * `keptChoice`): signing in leaves this page and comes back without the address. No imports: web/entry.ts reads it
 * before the app loads.
 */
export const CHOICE_KEY = 'labib:plan-choice';

export interface SiteChoice { kind: 'personal' | 'work'; members?: number; interval?: 'yearly' }

export function choiceFromSite(search: string): SiteChoice | null {
  const q = new URLSearchParams(search);
  const plans = q.get('plans');
  if (plans !== 'business' && plans !== 'individual') return null;
  const people = Number(q.get('people'));
  return {
    kind: plans === 'business' ? 'work' : 'personal',
    ...(plans === 'business' && Number.isInteger(people) && people > 0 ? { members: people } : {}),
    ...(q.get('billing') === 'yearly' ? { interval: 'yearly' as const } : {}),
  };
}

export function takeSiteChoice(search: string): void {
  const asked = choiceFromSite(search);
  if (asked) try { sessionStorage.setItem(CHOICE_KEY, JSON.stringify(asked)); } catch { /* the plans open as they always do */ }
}
