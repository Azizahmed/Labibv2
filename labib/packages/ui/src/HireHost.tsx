/**
 * The Hire a team pages as one overlay over the whole window. It is mounted once in a root of its own (`mountHire`), so
 * AppuBot's modal host needs no edit, and shows whichever page `openHire` asked for. Each page has the one ✕ (CloseButton.tsx) and closes on Escape
 * (not while it is hiring).
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { getHireUi, subscribeHire } from './hireStore';

// the pages and the catalogue they carry are a chunk of their own, fetched the first time one opens
const HireGallery = lazy(() => import('./HireGallery').then((m) => ({ default: m.HireGallery })));
const HirePage = lazy(() => import('./HirePage').then((m) => ({ default: m.HirePage })));
const TeamWizard = lazy(() => import('./TeamWizardView').then((m) => ({ default: m.TeamWizard })));

export function HireHost() {
  const ui = useSyncExternalStore(subscribeHire, getHireUi, getHireUi);
  if (!ui.bridge || !ui.page) return null;
  return (
    <Suspense fallback={null}>
      {ui.page === 'gallery' ? <HireGallery bridge={ui.bridge} />
        : ui.page === 'team' && ui.teamId ? <TeamWizard key={ui.teamId} bridge={ui.bridge} teamId={ui.teamId} />
        : <HirePage bridge={ui.bridge} fromGallery={ui.fromGallery === true} />}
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
