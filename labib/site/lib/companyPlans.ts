'use client';
/**
 * Whether company plans are sold: asked of the server's public catalog once the page is open, like the offer
 * (lib/useStarterOffer.ts). The owner opened them on 2027-01-02, so the page starts with them open: nobody sees "coming
 * soon" for a moment first. The server's `COMPANY_PLANS` can close them again, and the page follows its answer.
 */
import { useEffect, useState } from 'react';
import { CATALOG_URL } from './offer';

/** a catalog that sells them: Work plans, and not marked `soon` */
export function companyPlansOpen(catalog: unknown): boolean {
  const work = (catalog as { work?: { plans?: unknown; soon?: unknown } } | null)?.work;
  return !!work && Array.isArray(work.plans) && work.plans.length > 0 && work.soon !== true;
}

export function useCompanyPlansOpen(): boolean {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let live = true;
    fetch(CATALOG_URL, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (live && json) setOpen(companyPlansOpen(json)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return open;
}
