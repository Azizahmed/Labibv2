/**
 * In a shared tab's page itself (its main world): WebMCP, as Labib's own web windows give it (@labib/webmcp `page.ts`).
 * It passes the page's tools and their answers to content/tab.ts over events on the document. Everything said here is
 * the page's own to see and to fake: the background treats it as page content.
 */
import { installWebMcp } from '@labib/webmcp/page';

const w = window as unknown as { __labibPage?: true };
if (!w.__labibPage) {
  Object.defineProperty(w, '__labibPage', { value: true });
  const say = (m: unknown[]) => document.dispatchEvent(new CustomEvent('labib:page', { detail: JSON.stringify(m) }));
  installWebMcp({
    tools: (json) => say(['tools', json]),
    listen: (fn) => document.addEventListener('labib:call', (e) => {
      try { const [id, name, input] = JSON.parse(String((e as CustomEvent).detail)) as [string, string, string]; fn(id, name, input); } catch { /* not ours */ }
    }),
    done: (id, ok, text) => say(['done', id, ok, text]),
    interact: async () => { say(['person']); },
    interactDone: () => undefined,
  });
}
