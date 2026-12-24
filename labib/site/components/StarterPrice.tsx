'use client';
/**
 * Starter's price, on the pricing page and in the home page's tag. Both are built showing the plan's own price; once
 * the page is open they follow the pre-launch offer in the server's catalog (lib/useStarterOffer.ts): the pricing page
 * shows the plan's price struck through beside the offer's, with the label and the price that comes after, and the
 * home page's tag says the offer's price, how long it lasts and what comes after.
 */
import { offerWords } from '@/lib/offer';
import { num, t, type Lang } from '@/lib/strings';
import { useStarterOffer } from '@/lib/useStarterOffer';

export function StarterPrice({ lang, amount, per }: { lang: Lang; amount: number; per: string }) {
  const offer = useStarterOffer(amount);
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

/** the home page's tag: what the cheapest cloud plan costs now */
export function StarterTag({ lang, amount }: { lang: Lang; amount: number }) {
  const offer = useStarterOffer(amount);
  return <span className="offer-tag">{offer ? t(lang, 'hero.offer', { line: offerWords(lang, offer, amount).line }) : t(lang, 'hero.trial', { price: amount })}</span>;
}
