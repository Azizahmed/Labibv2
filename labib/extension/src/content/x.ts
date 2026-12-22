/**
 * On X, while the person has it on: a reply of theirs that names Labib is passed on once X has taken it. Nothing is
 * read before they press Reply themselves, and nothing without the name leaves the page.
 */
import type { FromTab } from '../shared/types';
import { SEND_BUTTONS, boxOf, boxText, replyIn } from './xPage';

const w = window as unknown as { __labibX?: true };
if (!w.__labibX) {
  w.__labibX = true;
  const ask = <T>(m: FromTab) => chrome.runtime.sendMessage(m) as Promise<T>;

  const watch = async (from: Element) => {
    const box = boxOf(from);
    const reply = box && replyIn(box, { document, path: location.pathname });
    if (!box || !reply || !reply.text.includes('@')) return;
    const { handle } = await ask<{ handle: string }>({ labib: 'x-config' }).catch(() => ({ handle: '' }));
    if (!handle || !new RegExp(`(^|[^A-Za-z0-9_@])@${handle}(?![A-Za-z0-9_])`, 'i').test(reply.text)) return;
    // X empties the box, or closes it, when the reply is posted; one it refused stays as it was
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => { setTimeout(r, 250); });
      if (!box.isConnected || boxText(box) !== reply.text) {
        // emptied and not edited: an edit is the person still writing
        if (!box.isConnected || !boxText(box)) void ask({ labib: 'x-reply', reply }).catch(() => undefined);
        return;
      }
    }
  };

  document.addEventListener('click', (e) => {
    const b = e.isTrusted && e.target instanceof Element ? e.target.closest(SEND_BUTTONS) : null;
    if (b && b.getAttribute('aria-disabled') !== 'true' && !(b as HTMLButtonElement).disabled) void watch(b);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.isTrusted && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target instanceof Element && e.target.closest('[data-testid^="tweetTextarea_"]')) void watch(e.target);
  }, true);
}
