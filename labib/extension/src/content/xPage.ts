/** Reading a reply on X out of the page: where it is written, what it answers, and whether it went. */
import type { XReply } from '../shared/types';

export const SEND_BUTTONS = '[data-testid="tweetButton"], [data-testid="tweetButtonInline"]';
const BOX = '[data-testid^="tweetTextarea_"]';
const POST = 'article[data-testid="tweet"]';

const textOf = (el: Element | null | undefined): string => ((el as HTMLElement | null)?.innerText ?? el?.textContent ?? '').replace(/\u00a0/g, ' ').trim();
export const boxText = (box: Element): string => textOf(box).replace(/\n{3,}/g, '\n\n');

/** The composer a press or a shortcut sends: the one in the same dialog, or on the page beside the button. */
export function boxOf(from: Element): Element | null {
  const typed = from.closest(BOX);
  if (typed) return typed;
  let scope: Element | null = from.closest('[role="dialog"]') ?? from.parentElement;
  while (scope) {
    const all = [...scope.querySelectorAll(BOX)].filter((b) => b.getAttribute('data-testid')?.match(/^tweetTextarea_\d+$/));
    const box = all.find((b) => boxText(b)) ?? all[0];
    if (box) return box;
    scope = scope.parentElement;
  }
  return null;
}

function read(post: Element): { url?: string; author?: string; text: string } {
  const link = [...post.querySelectorAll('a[href*="/status/"]')].map((a) => /^\/?(?:https:\/\/(?:x|twitter)\.com)?\/?([A-Za-z0-9_]{1,15})\/status\/(\d+)/.exec(a.getAttribute('href') ?? '')).find(Boolean);
  return {
    ...(link ? { url: `https://x.com/${link[1]}/status/${link[2]}` } : {}),
    author: textOf(post.querySelector('[data-testid="User-Name"]')).split('\n').filter((l) => l && !/^·|^\d+[smhd]$/.test(l)).slice(0, 2).join(' '),
    text: textOf(post.querySelector('[data-testid="tweetText"]')),
  };
}

/** The reply in `box` with what it answers; null for a post of its own. */
export function replyIn(box: Element, page: { document: Document; path: string }): XReply | null {
  const text = boxText(box);
  if (!text) return null;
  const dialog = box.closest('[role="dialog"]');
  // in the dialog the post above the box is the one answered; without one there it is a new post, whatever page is behind it
  const posts = [...(dialog ?? page.document.querySelector('[data-testid="primaryColumn"]') ?? page.document).querySelectorAll(POST)].map(read);
  let at: number;
  if (dialog) at = posts.length - 1;
  else {
    const id = /\/status\/(\d+)/.exec(page.path)?.[1];
    if (!id) return null;
    at = posts.findIndex((p) => p.url?.endsWith(`/${id}`));
    if (at < 0) return { text, postUrl: `https://x.com${/^\/[A-Za-z0-9_]{1,15}\/status\/\d+/.exec(page.path)?.[0] ?? ''}`, thread: [] };
  }
  const post = posts[at];
  if (!post) return null;
  return {
    text, ...(post.url ? { postUrl: post.url } : {}), ...(post.author ? { author: post.author } : {}), ...(post.text ? { postText: post.text } : {}),
    thread: posts.slice(Math.max(0, at - 5), at).filter((p) => p.text).map((p) => `${p.author ?? ''}: ${p.text}`),
  };
}
