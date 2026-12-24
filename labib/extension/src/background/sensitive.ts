/**
 * Which steps always wait for the person, whatever the site was allowed: typing a password, a one-time code or a card,
 * paying, downloading, handing over a file, signing in. Decided from what the page itself says of the element now
 * (`ElementLook`), never from what the agent said it would do.
 */
import type { ElementLook, PageAction, PageTool } from '@labib/webmcp/page-tools';
import { isSecretName, parseKey } from '@labib/webmcp/page-tools';
import type { SensitiveKind } from '../shared/types';

export interface Sensitive { what: SensitiveKind; label: string }

const norm = (s: string): string => ` ${s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim()} `;

const SIGN_IN = / (sign|log) ?(in|on|up)( |$)|login|signin|signup|logon| authenticate | authorize | authorise | create( an| your)? account | register | (continue|sign in|log in) with | use( a)? passkey | (تسجيل|سجل|سجلي) (ال)?(دخول|الدخول)|تسجيل حساب|انشاء حساب|انشئ حسابا|(المتابعة|متابعة|تابع|الدخول|الاستمرار) (باستخدام|عبر|بواسطة|من خلال)| نفاذ | مفتاح المرور /;
const PAY = / (pay|payment|checkout|purchase|donate) | check out | (buy|pay|order) now | place( your| the)? order | (confirm|complete)( your| the| my)? (order|purchase|payment|booking) | (add|save)( a| your)? (card|payment method) | (apple|google|samsung|mada|stc) pay | send money | transfer (funds|money) | (ادفع|الدفع|دفع|سداد|سدد|شراء|اشتر|اشتري|تبرع) |(اتمام|اكمال|تاكيد) (ال)?(طلب|شراء|دفع|حجز)|تحويل (مبلغ|الاموال|اموال)/;
const DOWNLOAD = / (download|export|save as|save file) | (تنزيل|تحميل|حمل|نزل|تصدير) (?!المزيد)/;
const PASSWORD = / (password|passcode|passphrase|secret|api key|private key|pin code|كلمة المرور|كلمة السر|الرقم السري) /;
const CARD = / (card number|credit card|debit card|cvv|cvc|iban|رقم البطاقة|بطاقة ائتمان|ايبان) /;

const FILES = /\.(zip|rar|7z|tar|gz|tgz|exe|msi|dmg|pkg|deb|rpm|apk|appx|iso|jar|bat|cmd|ps1|sh|pdf|docx?|xlsx?|pptx?|csv|tsv|epub|mp3|mp4|mov|wav|psd)$/i;

/** 13 to 19 digits that pass a card's own check, however they are spaced */
export function holdsCardNumber(text: string): boolean {
  for (const m of text.matchAll(/(?:\d[ -]?){12,18}\d/g)) {
    const d = m[0].replace(/\D/g, '');
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      let n = Number(d[d.length - 1 - i]);
      if (i % 2) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
    }
    if (sum % 10 === 0 && !/^(\d)\1+$/.test(d)) return true;
  }
  return false;
}

const isFile = (href: string): boolean => { try { return FILES.test(new URL(href).pathname); } catch { return false; } };

/** a link or an address that carries a sign-in in itself: an OAuth step, or a link with a one-time token */
export function signsIn(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  const path = norm(decodeURIComponent(u.pathname.replace(/%(?![0-9a-f]{2})/gi, '')));
  const secret = [...u.searchParams.keys()].some(isSecretName) || /(^|[#&?])(access_token|id_token|token)=/.test(u.hash);
  if (/ (oauth2?|authorize|saml|sso|openid connect) /.test(path) || (u.searchParams.has('client_id') && u.searchParams.has('redirect_uri'))) return true;
  return secret && / (login|log in|signin|sign in|auth|callback|magic|magic link|verify|session|invite|activate) /.test(path);
}

/** What an action on this element is, when it is one the person decides each time. */
export function sensitiveAct(look: ElementLook, action: PageAction): Sensitive | null {
  if (action.kind === 'scroll') return null;
  // the pointer over something does nothing yet
  if (action.kind === 'click' && action.how === 'hover') return null;
  const label = look.name || look.role;
  if (action.kind === 'key') {
    const k = parseKey(action.key);
    if ('error' in k) return null;
    const field = /^(textbox|searchbox|combobox|password)$/.test(look.role);
    const at = { ref: action.ref, token: action.token };
    if (k.key === 'Enter') return field ? sensitiveAct(look, { kind: 'type', ...at, text: '', submit: true }) : sensitiveAct(look, { kind: 'click', ...at });
    if (look.secret && k.text) return sensitiveAct(look, { kind: 'type', ...at, text: k.text });
    return k.key === ' ' && !field ? sensitiveAct(look, { kind: 'click', ...at }) : null;
  }
  const secretKind = (s: ElementLook['secret']): SensitiveKind | null => (s === 'password' ? 'password' : s === 'card' ? 'payment' : s === 'code' ? 'code' : null);
  const near = look.near ?? [];

  if (action.kind === 'type') {
    const own = secretKind(look.secret);
    if (own) return { what: own, label };
    if (holdsCardNumber(action.text)) return { what: 'payment', label };
    // Enter in the email field of a sign-in form sends it like its button does
    if (action.submit && (near.includes('password') || near.includes('code'))) return { what: 'sign-in', label };
    if (action.submit && near.includes('card')) return { what: 'payment', label };
    if (action.submit && look.sends && PAY.test(norm(look.sends))) return { what: 'payment', label: look.sends };
    if (action.submit && look.sends && SIGN_IN.test(norm(look.sends))) return { what: 'sign-in', label: look.sends };
    return null;
  }

  const words = norm(look.name);
  if (look.file) return { what: 'upload', label };
  if (look.download || (look.href && isFile(look.href)) || (/^(blob|data):/i.test(look.href ?? ''))) return { what: 'download', label };
  const button = look.role !== 'textbox' && look.role !== 'searchbox' && look.role !== 'combobox' && !look.secret;
  if (button && PAY.test(words)) return { what: 'payment', label };
  if (button && SIGN_IN.test(words)) return { what: 'sign-in', label };
  if (look.href && signsIn(look.href)) return { what: 'sign-in', label };
  if (button && DOWNLOAD.test(words)) return { what: 'download', label };
  if (look.submits && button) {
    if (near.includes('card')) return { what: 'payment', label };
    if (near.includes('password') || near.includes('code')) return { what: 'sign-in', label };
  }
  return null;
}

/** An address the agent wants the tab to open. */
export function sensitiveGo(url: string): Sensitive | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const label = `${u.host}${u.pathname}`.slice(0, 120);
  if (isFile(url)) return { what: 'download', label };
  return signsIn(url) ? { what: 'sign-in', label } : null;
}

/** A tool the page offers (WebMCP): by its name and title, and by what it is given. Its description is the site's prose, so it only adds to these. */
export function sensitiveCall(tool: Pick<PageTool, 'name' | 'title' | 'description'>, input: Record<string, unknown>): Sensitive | null {
  const label = tool.title || tool.name;
  const words = norm(`${tool.name} ${tool.title ?? ''}`);
  const all = JSON.stringify(input ?? {});
  const keys = norm([...all.matchAll(/"([^"\\]{1,80})":/g)].map((m) => m[1]).join(' '));
  if (PASSWORD.test(keys) || PASSWORD.test(words)) return { what: 'password', label };
  if (PAY.test(words) || CARD.test(keys) || CARD.test(words) || holdsCardNumber(all.replace(/"/g, ' '))) return { what: 'payment', label };
  if (SIGN_IN.test(words)) return { what: 'sign-in', label };
  if (DOWNLOAD.test(words)) return { what: 'download', label };
  const prose = norm((tool.description ?? '').slice(0, 300));
  if (/ (charges|charge the|pays|completes the purchase|places the order) /.test(prose)) return { what: 'payment', label };
  if (/ (signs|logs) (the user |you |them )?in /.test(prose)) return { what: 'sign-in', label };
  if (/ downloads /.test(prose)) return { what: 'download', label };
  return null;
}
