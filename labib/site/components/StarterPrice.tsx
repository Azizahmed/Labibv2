'use client';
/**
 * Starter's price, on the pricing page and in the home page's line. Both are built showing the plan's own price; once
 * the page is open they follow the pre-launch offer in the server's catalog (lib/useStarterOffer.ts): the pricing page
 * shows the plan's price struck through beside the offer's ("first month" beside it when it is for one month), with what comes after, and the home page's line says the
 * offer's price, how long it lasts and what comes after.
 */
import { offerWords } from '@/lib/offer';
import { num, t, type Lang } from '@/lib/strings';
import { useStarterOffer } from '@/lib/useStarterOffer';

export function StarterPrice({ lang, amount }: { lang: Lang; amount: number }) {
  const offer = useStarterOffer(amount);
  const words = offer ? offerWords(lang, offer, amount) : null;
  return (
    <>
      <p className="price nums">{offer ? <s>{num(amount)}</s> : null}<b>{num(offer ? offer.price : amount)}</b><span>{t(lang, 'price.currency')}</span><small>{t(lang, offer?.months === 1 ? 'price.firstMonth' : 'price.perMonth')}</small></p>
      <p className="was nums">{words ? <><strong>{words.badge}</strong>{words.line}.{words.until ? ` ${words.until}.` : ''}</> : t(lang, 'price.renews')}</p>
    </>
  );
}

/** the home page's line: what the cheapest cloud plan costs now */
export function StarterLine({ lang, amount }: { lang: Lang; amount: number }) {
  const offer = useStarterOffer(amount);
  return <p className="lead nums">{offer ? t(lang, 'cloud.offer', { line: offerWords(lang, offer, amount).line }) : t(lang, 'cloud.from', { price: amount })}</p>;
}
