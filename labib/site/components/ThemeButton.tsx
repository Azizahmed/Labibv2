'use client';
import { turnLook } from '@/lib/look';

/** Light or dark, by the reader's own choice (lib/look.ts) */
export function ThemeButton({ label }: { label: string }) {
  return (
    <button className="theme needs-js" type="button" onClick={turnLook} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></svg>
    </button>
  );
}
