/**
 * LABIB: an agent's login status in the window's language (labib.ft.login.*): chat-core `providerLogin`'s label and
 * detail, the account and plan set apart. English is chat-core's own.
 */
import { getLocale, t, type ProviderLoginView } from '@appubot/chat-core';
import { loginDetailWords } from '@labib/ui/appWords';

const LABELS: Record<ProviderLoginView['kind'], string> = {
  logged_in: 'labib.ft.login.loggedIn',
  logged_out: 'labib.ft.login.notLoggedIn',
  not_installed: 'labib.ft.login.notInstalled',
  error: 'labib.ft.login.error',
  unknown: 'labib.ft.login.installed',
};

/** `providerLogin`'s view, its words in the window's language */
export function loginViewWords(v: ProviderLoginView, lang: string = getLocale()): ProviderLoginView {
  if (lang !== 'ar') return v;
  const label = v.kind === 'logged_in' && v.label === 'Ready' ? t('labib.ft.login.ready') : t(LABELS[v.kind]);
  // the free agent's "Free models · No account needed" said in Arabic; an account or plan that is a name kept whole
  const detail = v.detail === undefined ? undefined : v.kind === 'unknown' ? t('labib.ft.login.cantCheck') : loginDetailWords(v.detail, lang);
  return { ...v, label, ...(detail !== undefined ? { detail } : {}) };
}
