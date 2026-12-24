/** The pattern the browser is asked for: the site's host (a pattern takes no port). */
export const hostPattern = (site: string): string => { const u = new URL(site); return `${u.protocol}//${u.hostname}/*`; };
export const ALL_ORIGINS = ['https://*/*', 'http://*/*'];
export const X_ORIGINS = ['https://x.com/*', 'https://twitter.com/*'];
/** a page an agent can work on, as far as its address says (Chrome's own store and pages take no extension) */
export const isWebPage = (url: string | undefined): boolean => /^https?:\/\//.test(url ?? '') && !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)(\/|$)/.test(url!);
