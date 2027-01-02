/**
 * LABIB: the web version (docs/HOME-DESIGN.md, "The web"): there is no Labib in a browser, so the window is there only
 * on a cloud computer. This says what a signed-in person sees instead when none can be opened. Pure; WebHome.tsx draws it.
 */
// the screens' own rules are shared with the phone's first run
export { webScreen, type WebScreen } from '@labib/ui/accountPages';

/**
 * What the page says while the cloud computer it is on hasn't answered in this tab (`there`: it has, or its saved copy is
 * on screen, or the person asked for the window). null: the window itself, which also says a refusal (unpaired, too old).
 * A computer that was asleep is given longer (`veryLate`) than one that was running (`late`) before it is called failed.
 */
export function comingUp(o: { on: boolean; there: boolean; conn: string; asleep: boolean; late: boolean; veryLate: boolean }): 'opening' | 'waking' | 'failed' | null {
  if (!o.on || o.there || o.conn === 'unauthorized' || o.conn === 'incompatible') return null;
  if (o.veryLate || (o.late && !o.asleep)) return 'failed';
  return o.asleep ? 'waking' : 'opening';
}

/**
 * A file's type as the web version hands it to the browser. A blob: page has this site's own origin (the account pages,
 * the operators' panel), so what a browser would open as a document, agent-made as it may be, is only ever text there.
 */
export function inertType(mime: string): string {
  return /^\s*(text\/html|(text|application)\/([\w.-]+\+)?xml)\b/i.test(mime) ? 'text/plain;charset=utf-8' : mime;
}

/** where a link in a chat may point in the web version: out to another page or a heading, never a path on this site */
export const webHref = (href: string | undefined): string | undefined => (href && /^(https?:|mailto:|#)/i.test(href) ? href : undefined);

/** a team with room that nobody was invited to yet, for a person who can invite (`used` counts invitations too) */
export const asksToInvite = (t: { role: string; used: number; seats?: number | undefined; status?: string | undefined }): boolean =>
  t.role === 'admin' && t.used <= 1 && (t.seats ?? 0) > 1 && t.status !== 'ended';
