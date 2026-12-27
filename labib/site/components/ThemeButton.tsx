'use client';
/** Light or dark, by the reader's own choice, kept in this browser. Until it is pressed, the page follows the device. */
export function ThemeButton({ label }: { label: string }) {
  const turn = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('labib:look', root.dataset.theme); } catch { /* private window: it lasts until the page closes */ }
  };
  return (
    <button className="theme needs-js" type="button" onClick={turn} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></svg>
    </button>
  );
}
