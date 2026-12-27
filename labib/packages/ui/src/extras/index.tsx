/**
 * The photos and the voice minutes of a Labib account: what is left of each, where it came from (the plan's month, the
 * free ones, bought ones), and a button that buys more. Settings › Billing shows both; Settings › Photos the photos.
 * The numbers are the server's (`CloudExtras`); one the server doesn't offer isn't shown.
 */
import type { ComponentType, ReactNode } from 'react';
import { getLocale, t } from '@appubot/chat-core';
import type { CloudExtra, CloudExtras, CloudPhotoAllowance, CloudVoiceAllowance } from '@appubot/protocol';
import { dateWords } from '../accountPages/words';
import { useLang } from '../lang';
import { speechMinutes, speechPrice } from '../voiceSpeech/notice';

/** the title in English: the page says it in the interface's language, and Settings' search lands on it */
export const EXTRAS_TITLE = 'Photos and voice minutes';

export interface ExtraFacts {
  /** "Photos left: 87" */
  left: string;
  /** what is used of what was given, 0 to 1 */
  used: number;
  /** "Your plan’s photos used this month: 13 of 100", a line for each source that gave any, and when the plan's count starts again */
  lines: string[];
  /** "Buy 100 photos · SAR 10" */
  buy: string;
}

interface Pool { given: number; used: number }
/** kept whole inside a line of the other direction */
const whole = (s: string): string => `⁨${s}⁩`;

function facts(pools: { plan?: Pool; free: Pool; bought: Pool }, renewsAt: number | undefined, say: { left: string; line: (k: 'plan' | 'free' | 'bought', p: Pool) => string; buy: string }): ExtraFacts {
  const all = [pools.plan, pools.free, pools.bought].filter((p): p is Pool => !!p && p.given > 0);
  const given = all.reduce((n, p) => n + p.given, 0);
  const lines = (['plan', 'free', 'bought'] as const).flatMap((k) => { const p = pools[k]; return p && p.given > 0 ? [say.line(k, p)] : []; });
  if (renewsAt) lines.push(t('labib.extras.renews', { date: whole(dateWords(renewsAt)) }));
  return { left: say.left, used: given ? Math.min(1, all.reduce((n, p) => n + Math.min(p.used, p.given), 0) / given) : 1, lines, buy: say.buy };
}

export function photoFacts(a: CloudPhotoAllowance): ExtraFacts {
  const pool = (p: { photos: number; used: number }): Pool => ({ given: p.photos, used: p.used });
  return facts({ ...(a.plan ? { plan: pool(a.plan) } : {}), free: pool(a.free), bought: pool(a.bought) }, a.plan?.renewsAt, {
    left: t('labib.extras.photos.left', { n: String(a.remaining) }),
    line: (k, p) => t(`labib.extras.photos.${k}`, { used: String(p.used), total: String(p.given) }),
    buy: t('labib.extras.photos.buy', { n: String(a.pack.photos), price: whole(speechPrice(getLocale(), a.pack.price)) }),
  });
}

export function voiceFacts(a: CloudVoiceAllowance): ExtraFacts {
  const pool = (p: { seconds: number; usedSeconds: number }): Pool => ({ given: p.seconds, used: p.usedSeconds });
  return facts({ ...(a.plan ? { plan: pool(a.plan) } : {}), free: pool(a.free), bought: pool(a.bought) }, a.plan?.renewsAt, {
    left: t('labib.speech.left', { n: speechMinutes(a.remainingSeconds) }),
    line: (k, p) => t(`labib.speech.${k}`, { used: speechMinutes(p.used), total: speechMinutes(p.given) }),
    buy: t('labib.speech.buy', { price: whole(speechPrice(getLocale(), a.extraHour)) }),
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface ExtrasKit {
  Button: ComponentType<any>;
  Meter: ComponentType<{ value: number; className?: string }>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** one of the two: its name, what is left, how much is used, where it came from, and its button (none without `onBuy`) */
export function ExtraRow({ kit, icon, title, facts: f, busy, disabled, onBuy }: {
  kit: ExtrasKit; icon?: ReactNode; title: string; facts: ExtraFacts; busy?: boolean; disabled?: boolean; onBuy?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start gap-3 px-4 py-3">
      {icon}
      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
        <p className="text-copy leading-5 font-medium text-fg">{title}</p>
        <p className="text-copy leading-5 font-semibold text-fg tabular-nums">{f.left}</p>
        <kit.Meter value={f.used} className="my-1 w-full max-w-[320px]" />
        {f.lines.map((line) => <p key={line} className="text-ui leading-5 text-muted tabular-nums">{line}</p>)}
      </div>
      {onBuy ? <kit.Button size="sm" variant="secondary" loading={busy} disabled={busy || disabled} onClick={onBuy}>{f.buy}</kit.Button> : null}
    </div>
  );
}

/** the rows Settings › Billing shows, in order; none: the server offers neither */
export const extrasShown = (e: CloudExtras): CloudExtra[] => (['photos', 'voice'] as const).filter((k) => e[k]?.available);

export function ExtrasRows({ kit, extras, buying, icons, onBuy }: {
  kit: ExtrasKit; extras: CloudExtras; buying?: CloudExtra | null; icons?: Partial<Record<CloudExtra, ReactNode>>; onBuy: (extra: CloudExtra) => void;
}) {
  useLang(); // draws again in the other language
  return (
    <>
      {extrasShown(extras).map((k) => (
        <ExtraRow
          key={k} kit={kit} icon={icons?.[k]} title={t(`labib.extras.${k}`)} facts={k === 'photos' ? photoFacts(extras.photos!) : voiceFacts(extras.voice!)}
          busy={buying === k} disabled={!!buying} onBuy={() => onBuy(k)}
        />
      ))}
    </>
  );
}
