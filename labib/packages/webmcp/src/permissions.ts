/**
 * A page's tool runs on the site for the user, signed in as them, so the first call on a site in a chat waits for the
 * user's "Allow" on a card (AppuBot's question card, as the Vault's first use does: `VaultService.allowOnce`). The
 * answer holds for that site in that chat until Labib quits; "Don't allow" is not remembered, so the bot may ask again
 * only by calling again (its tool's answer tells it not to).
 *
 * A site is the page's origin (scheme, host and port): `https://shop.example` and `https://pay.shop.example` are two.
 */

/** The site of a page's address, or undefined for anything but an http(s) page. */
export function siteOf(url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : undefined;
  } catch {
    return undefined;
  }
}

export type Decision = 'allowed' | 'declined' | 'unanswered';

export class SiteGrants {
  private allowed = new Map<string, Set<string>>();
  /** cards waiting for an answer, so two calls at once raise one card */
  private asking = new Map<string, Promise<Decision>>();

  has(threadId: string, site: string): boolean {
    return this.allowed.get(threadId)?.has(site) ?? false;
  }

  allow(threadId: string, site: string): void {
    let set = this.allowed.get(threadId);
    if (!set) this.allowed.set(threadId, (set = new Set()));
    set.add(site);
  }

  /** the sites a chat may use without asking */
  sites(threadId: string): string[] {
    return [...(this.allowed.get(threadId) ?? [])];
  }

  forget(threadId: string): void {
    this.allowed.delete(threadId);
  }

  /** Remove on the Browser tab: the chat asks again on its next call there; false: it was not allowed */
  revoke(threadId: string, site: string): boolean {
    const set = this.allowed.get(threadId);
    const had = set?.delete(site) ?? false;
    if (set && !set.size) this.allowed.delete(threadId);
    return had;
  }

  /** every chat's allowed sites, in the order they were allowed */
  entries(): { threadId: string; site: string }[] {
    return [...this.allowed].flatMap(([threadId, sites]) => [...sites].map((site) => ({ threadId, site })));
  }

  /** `allowed` at once if the chat may use the site, else what `ask` (the card) answers; "Allow" is kept */
  async ensure(threadId: string, site: string, ask: () => Promise<Decision>): Promise<Decision> {
    if (this.has(threadId, site)) return 'allowed';
    const key = `${threadId}\n${site}`;
    let p = this.asking.get(key);
    if (!p) {
      p = ask().then((d) => {
        if (d === 'allowed') this.allow(threadId, site);
        return d;
      }, () => 'unanswered' as const).finally(() => this.asking.delete(key));
      this.asking.set(key, p);
    }
    return p;
  }
}
