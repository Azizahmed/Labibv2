'use client';
/**
 * The pre-launch offer on Starter, asked of the server's public catalog once the page is open (lib/offer.ts): null
 * until the answer is here, and for good when the offer is off or the server is out of reach, so a page keeps the
 * plan's own price. The one request these pages make: to Labib's own server, with no cookie.
 */
import { useEffect, useState } from 'react';
import { CATALOG_URL, starterOffer, type StarterOffer } from './offer';

export function useStarterOffer(regular: number): StarterOffer | null {
  const [offer, setOffer] = useState<StarterOffer | null>(null);
  useEffect(() => {
    let live = true;
    fetch(CATALOG_URL, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (live) setOffer(starterOffer(json, regular, Date.now())); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [regular]);
  return offer;
}
