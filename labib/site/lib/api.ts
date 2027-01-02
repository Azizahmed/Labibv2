'use client';
import { SITE } from '@labib/brand';
import type { Lang } from './strings';

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || SITE.api).replace(/\/+$/, '');

export const CUSTOMER_TOKEN_KEY = 'labib:web:token';
export const ADMIN_SESSION_KEY = 'labib:admin:session';

export interface AdminSession {
  token: string;
  panelToken: string;
  email: string;
  role: 'owner' | 'viewer' | 'support' | 'finance' | 'tech';
  totpEnrolled: boolean;
}

export class ApiClientError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number, public reason?: string) {
    super(message);
    this.name = 'ApiClientError';
  }
}

/** the operator has to sign in again. A wrong authenticator code answers 401 too, and that one ends nothing */
export const sessionEnded = (e: unknown): boolean => e instanceof ApiClientError && e.status === 401 && e.code !== 'badCode';

export async function apiFetch<T>(path: string, opts: {
  method?: string;
  token?: string | null;
  panelToken?: string | null;
  body?: unknown;
} = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.panelToken) headers['x-panel-token'] = opts.panelToken;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try { json = text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { /* plain text */ }
  if (!res.ok) {
    const err = (json.error ?? {}) as { code?: string; message?: string; retryAfter?: number; reason?: string };
    throw new ApiClientError(res.status, err.code ?? `http_${res.status}`, err.message ?? text.slice(0, 200) ?? `HTTP ${res.status}`, err.retryAfter, err.reason);
  }
  return json as T;
}

export function fmtSar(halalas: number, lang: Lang): string {
  const v = halalas / 100;
  const n = Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return lang === 'ar' ? `${n} ر.س` : `${n} SAR`;
}

/** the month by its name: "7 يناير 2027" can't be read as another date, as "2027/01/07" can */
const DATES: Record<Lang, string> = { ar: 'ar-SA-u-ca-gregory-nu-latn', en: 'en-GB' };
const DAY = { day: 'numeric', month: 'long', year: 'numeric' } as const;
export function fmtDate(ms: number | null | undefined, lang: Lang): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat(DATES[lang], { ...DAY, timeZone: 'Asia/Riyadh' }).format(ms);
}

export function fmtDateTime(ms: number | null | undefined, lang: Lang): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat(DATES[lang], { ...DAY, hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }).format(ms);
}

export function loadCustomerToken(): string | null {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(CUSTOMER_TOKEN_KEY); } catch { return null; }
}

export function saveCustomerToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) localStorage.setItem(CUSTOMER_TOKEN_KEY, token);
    else localStorage.removeItem(CUSTOMER_TOKEN_KEY);
  } catch { /* ignore */ }
}

/**
 * The app's and the emails' links come here signed in: `/account/#plan&t=<pass>`, a pass good once and for two minutes
 * (`GET /account/plan` on the server), traded for this browser's own session. Null when there is none or it is too late.
 */
export async function sessionFromPass(hash: string): Promise<string | null> {
  const pass = new URLSearchParams(hash.replace(/^#/, '')).get('t');
  if (!pass) return null;
  return apiFetch<{ token: string }>('/v1/auth/site', { method: 'POST', body: { t: pass } }).then((r) => r.token, () => null);
}
/** the section an address names, before anything else it carries ("plan" of `#plan&t=…`) */
export const partOf = (hash: string): string => hash.replace(/^#/, '').split('&')[0]!;

export function loadAdminSession(): AdminSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    return raw ? (JSON.parse(raw) as AdminSession) : null;
  } catch { return null; }
}

export function saveAdminSession(s: AdminSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (s) localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch { /* ignore */ }
}
