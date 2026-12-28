// LABIB: light, dark or the system's (`settings.theme`) as this device last knew it, for the frames before the settings
// are there: light for someone who never chose. Small on purpose: the web page's first script reads it (web/entry.ts).
export type Scheme = 'system' | 'light' | 'dark';

const KEY = 'labib:scheme';

export function savedScheme(): Scheme {
  try {
    const s = localStorage.getItem(KEY);
    return s === 'dark' || s === 'system' ? s : 'light';
  } catch { return 'light'; }
}

export function rememberScheme(scheme: Scheme): void {
  try { localStorage.setItem(KEY, scheme); } catch { /* storage unavailable */ }
}

/** Marks <html> with it before the first paint; lib/theme.ts keeps it from then on. */
export function paintSavedScheme(): void {
  const s = savedScheme();
  document.documentElement.classList.toggle('dark', s === 'dark' || (s === 'system' && matchMedia('(prefers-color-scheme: dark)').matches));
}
