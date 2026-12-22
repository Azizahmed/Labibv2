/** X's side in the background: the content script's registration, and what it may hand over. */
import { X_ORIGINS } from '../shared/hosts';
import type { XReply } from '../shared/types';

export { X_ORIGINS };
const ID = 'labib-x';

/** The script runs on X only while the person has it on, and only with X's permission. */
export async function registerX(on: boolean): Promise<boolean> {
  const had = (await chrome.scripting.getRegisteredContentScripts({ ids: [ID] }).catch(() => [])).length > 0;
  const may = on && (await chrome.permissions.contains({ origins: X_ORIGINS }));
  if (may && !had) await chrome.scripting.registerContentScripts([{ id: ID, matches: X_ORIGINS, js: ['content/x.js'], runAt: 'document_idle', persistAcrossSessions: true }]);
  if (!may && had) await chrome.scripting.unregisterContentScripts({ ids: [ID] });
  if (may && !had) {
    // tabs on X already open have no script yet
    for (const t of await chrome.tabs.query({ url: X_ORIGINS })) if (t.id !== undefined) await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content/x.js'] }).catch(() => undefined);
  }
  return may;
}

export const cleanHandle = (h: string): string => (/^@?([A-Za-z0-9_]{1,15})$/.exec(h.trim()) ?? [])[1] ?? '';
export const names = (text: string, handle: string): boolean => !!handle && new RegExp(`(^|[^A-Za-z0-9_@])@${handle}(?![A-Za-z0-9_])`, 'i').test(text);

/** What the page's script said, held to its shape: a page can't be trusted to keep it. */
export function readReply(v: unknown): XReply | null {
  const r = v as Partial<Record<keyof XReply, unknown>> | null;
  if (!r || typeof r.text !== 'string' || !r.text.trim()) return null;
  const line = (s: unknown, max: number) => (typeof s === 'string' && s.trim() ? s.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : undefined);
  const postUrl = line(r.postUrl, 300);
  const author = line(r.author, 80);
  const postText = line(r.postText, 5000);
  return {
    text: r.text.trim().slice(0, 5000),
    ...(postUrl && /^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+$/.test(postUrl) ? { postUrl } : {}),
    ...(author ? { author } : {}), ...(postText ? { postText } : {}),
    thread: (Array.isArray(r.thread) ? r.thread : []).map((t) => line(t, 1000)).filter((t): t is string => !!t).slice(-5),
  };
}
