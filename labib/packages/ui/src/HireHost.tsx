/**
 * The Hire a team pages as one overlay over the whole window. It is mounted once in a root of its own (`mountHire`), so
 * AppuBot's modal host needs no edit, and shows whichever page `openHire` asked for. Escape closes it.
 */
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { closeHire, getHireUi, subscribeHire } from './hireStore';

// the pages and the catalogue they carry are a chunk of their own, fetched the first time one opens
const HireGallery = lazy(() => import('./HireGallery').then((m) => ({ default: m.HireGallery })));
const HirePage = lazy(() => import('./HirePage').then((m) => ({ default: m.HirePage })));
const TeamWizard = lazy(() => import('./TeamWizard').then((m) => ({ default: m.TeamWizard })));

export function HireHost() {
  const ui = useSyncExternalStore(subscribeHire, getHireUi, getHireUi);
  const open = ui.page !== null && ui.bridge !== null;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') closeHire(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!ui.bridge || !ui.page) return null;
  return (
    <Suspense fallback={null}>
      {ui.page === 'gallery' ? <HireGallery bridge={ui.bridge} />
        : ui.page === 'team' && ui.teamId ? <TeamWizard key={ui.teamId} bridge={ui.bridge} teamId={ui.teamId} />
        : <HirePage bridge={ui.bridge} />}
    </Suspense>
  );
}

let mounted = false;

/** Put the host in the window (once). */
export function mountHire(): void {
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  const el = document.createElement('div');
  el.id = 'labib-hire-root';
  document.body.append(el);
  createRoot(el).render(<HireHost />);
}
