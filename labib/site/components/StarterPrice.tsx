'use client';
/**
 * Starter's price on the pricing page. Built showing the plan's own price; once the page is open it asks Labib's server
 * for the public catalog, and while the pre-launch offer is on there it shows the plan's price struck through beside
 * the offer's, with the label and the price that comes after (lib/offer.ts). The one request the site makes: to
 * Labib's own server, with no cookie. If it fails, the plan's own price stays.
 */
import { useEffect, useState } from 'react';
import { CATALOG_URL, offerWords, starterOffer, type StarterOffer } from '@/lib/offer';
import { num, t, type Lang } from '@/lib/strings';

export function StarterPrice({ lang, amount, per }: { lang: Lang; amount: number; per: string }) {
  const [offer, setOffer] = useState<StarterOffer | null>(null);
  useEffect(() => {
    let live = true;
    fetch(CATALOG_URL, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (live) setOffer(starterOffer(json, amount, Date.now())); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [amount]);
  const words = offer ? offerWords(lang, offer, amount) : null;
  return (
    <>
      <p className="price">
        {offer ? <s>{num(amount)}</s> : null}<b>{num(offer ? offer.price : amount)}</b> <span>{t(lang, 'price.currency')}</span> <small>{per}</small>
      </p>
      {words ? (
        <p className="plan-offer">
          <strong>{words.badge}</strong> <span className="plan-off">{words.off}</span>
          <span className="plan-offer-line">{words.line}</span>
          {words.until ? <span className="plan-offer-line plan-offer-until">{words.until}</span> : null}
        </p>
      ) : null}
    </>
  );
}
