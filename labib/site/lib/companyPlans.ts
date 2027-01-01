'use client';
/**
 * Whether company plans are sold: asked of the server's public catalog once the page is open, like the offer
 * (lib/useStarterOffer.ts). The owner opens them in one place, the server's `COMPANY_PLANS`. Until the answer is here,
 * and when it doesn't come, they read "coming soon": a page never offers what the server would refuse.
 */
import { useEffect, useState } from 'react';
import { CATALOG_URL } from './offer';

/** a catalog that sells them: Work plans, and not marked `soon` */
export function companyPlansOpen(catalog: unknown): boolean {
  const work = (catalog as { work?: { plans?: unknown; soon?: unknown } } | null)?.work;
  return !!work && Array.isArray(work.plans) && work.plans.length > 0 && work.soon !== true;
}

export function useCompanyPlansOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(CATALOG_URL, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (live) setOpen(companyPlansOpen(json)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return open;
}
