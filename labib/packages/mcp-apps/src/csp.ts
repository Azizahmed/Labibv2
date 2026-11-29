/**
 * The view's sandbox: the Content-Security-Policy built from the origins its resource declared (`_meta.ui.csp`), and
 * the browser features it may use (`_meta.ui.permissions`).
 *
 * The specification's rules (apps.mdx, "Host Behavior" and "Content Security Policy Enforcement"): restrictive by
 * default, each declared kind of origin opens only its own directives, and nothing undeclared, ever. A host may be
 * stricter, and Labib is: there is no same-origin server behind the view (its address is Labib's own gateway), so
 * `'self'` is never given; `base-uri` is `'none'` unless declared; forms can't navigate (`form-action 'none'`); and the
 * policy carries the `sandbox` itself, so the document is sandboxed even if it is opened outside the chat's frame.
 * An origin is taken only when it is a plain origin (or a `*.` wildcard subdomain), so nothing declared can add a
 * directive, a keyword (`'unsafe-eval'`) or a scheme-wide source (`https:`, `*`).
 */
import type { ResourceCsp, ResourcePermissions } from './spec';

/** `scheme://host[:port][/path]`: https/wss anywhere, http/ws only on this computer */
const ORIGIN = /^(https|wss):\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:(\d{1,5}|\*))?(\/[A-Za-z0-9._~%/-]*)?$/i;
const LOCAL = /^(http|ws):\/\/(localhost|127\.0\.0\.1)(:(\d{1,5}|\*))?(\/[A-Za-z0-9._~%/-]*)?$/i;

/** The declared origins Labib can put in a policy, the rest dropped (and named, for the log). */
export function cleanOrigins(list: readonly string[] | undefined): { ok: string[]; dropped: string[] } {
  const ok: string[] = [];
  const dropped: string[] = [];
  for (const raw of list ?? []) {
    const s = raw.trim().replace(/\/$/, '');
    if ((ORIGIN.test(s) || LOCAL.test(s)) && !ok.includes(s)) ok.push(s);
    else if (!ORIGIN.test(s) && !LOCAL.test(s)) dropped.push(raw);
  }
  return { ok, dropped };
}

/** The resource's declared origins as Labib honours them (what `hostCapabilities.sandbox.csp` reports). */
export function approvedCsp(csp: ResourceCsp | undefined): ResourceCsp {
  const out: ResourceCsp = {};
  for (const k of ['connectDomains', 'resourceDomains', 'frameDomains', 'baseUriDomains'] as const) {
    const { ok } = cleanOrigins(csp?.[k]);
    if (ok.length) out[k] = ok;
  }
  return out;
}

/** What the sandbox lets the view do: scripts, and forms that its own scripts handle (they can't navigate). */
export const SANDBOX = 'allow-scripts allow-forms';

/** The policy for a view, from its resource's declared origins. */
export function buildCsp(csp: ResourceCsp | undefined): string {
  const a = approvedCsp(csp);
  const res = (a.resourceDomains ?? []).join(' ');
  const list = (l: string[] | undefined, none = "'none'") => (l?.length ? l.join(' ') : none);
  const withRes = (base: string) => (res ? `${base} ${res}` : base);
  return [
    "default-src 'none'",
    `script-src ${withRes("'unsafe-inline'")}`,
    `style-src ${withRes("'unsafe-inline'")}`,
    `img-src ${withRes('data: blob:')}`,
    `font-src ${withRes('data:')}`,
    `media-src ${withRes('data: blob:')}`,
    `connect-src ${list(a.connectDomains)}`,
    `frame-src ${list(a.frameDomains)}`,
    "object-src 'none'",
    `base-uri ${list(a.baseUriDomains)}`,
    "form-action 'none'",
    `sandbox ${SANDBOX}`,
  ].join('; ');
}

/**
 * The browser features Labib grants a view: only writing to the clipboard. The camera, the microphone and the
 * person's location are never lent to a connector's page in the chat (the specification lets a host decline them;
 * the view is told what it got, `hostCapabilities.sandbox.permissions`).
 */
export function grantedPermissions(p: ResourcePermissions | undefined): ResourcePermissions {
  return p?.clipboardWrite ? { clipboardWrite: {} } : {};
}

/** The frame's `allow` attribute for what was granted ('' for nothing). */
export function allowAttribute(p: ResourcePermissions): string {
  return p.clipboardWrite ? 'clipboard-write' : '';
}
