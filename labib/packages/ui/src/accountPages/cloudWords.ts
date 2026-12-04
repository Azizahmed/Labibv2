/**
 * Plan names and the cloud account's notices in the interface's language. Plans keep the catalog's English name in
 * English; in Arabic they read as Labib's site says them (`labib/site/lib/strings.ts` `plan.*`, held to it by
 * test/accountPages.test.ts): احترافي, فريق… A plan the site doesn't name yet keeps the catalog's name.
 */
import { getLocale, t } from '@appubot/chat-core';
import type { CloudPairedDevice } from '@appubot/protocol';
import { dateWords, iso } from './words';

const isAr = (): boolean => getLocale() === 'ar';

/** a plan's name: the catalog's in English, the site's in Arabic */
export function planWords(id: string | undefined, name: string): string {
  if (!isAr() || !id) return name;
  const key = `labib.plan.${id}`;
  const said = t(key);
  return said === key ? name : said;
}

/** "Free" / "مجاني": the plan of someone with no paid plan */
export const freePlanWords = (): string => t('labib.plan.free');

/** "3 h ago", "2 days ago", or the date: when a removed device was last used */
function usedWhen(at: number, now: number): string {
  const mins = Math.round((now - at) / 60_000);
  if (mins < 1) return t('labib.cloud.ago.now');
  if (mins < 60) return t('labib.cloud.ago.min', { n: iso(String(mins)) });
  const hours = Math.round(mins / 60);
  if (hours < 24) return t('labib.cloud.ago.hours', { n: iso(String(hours)) });
  const days = Math.round(hours / 24);
  return days < 7 ? t('labib.cloud.ago.days', { n: iso(String(days)) }) : dateWords(at, now);
}

/**
 * The notice after pairing made room by removing devices, in Arabic (devicesFull.ts `madeRoomNotice` asks for it when
 * the interface is Arabic and says English itself).
 */
export function madeRoomWords(replaced: CloudPairedDevice[], max: number, computer: string, now: number): { title: string; body: string } {
  const name = (d: CloudPairedDevice): string => `«${iso(d.name || t('labib.cloud.room.device'))}»`;
  const first = replaced[0];
  if (replaced.length === 1 && first) {
    return {
      title: t('labib.cloud.room.one', { device: name(first) }),
      body: first.lastSeenAt
        ? t('labib.cloud.room.oneBody', { computer, max, when: usedWhen(first.lastSeenAt, now) })
        : t('labib.cloud.room.oneBodyNever', { computer, max }),
    };
  }
  const names = replaced.map(name);
  return {
    title: t('labib.cloud.room.many', { count: iso(String(replaced.length)) }),
    body: t('labib.cloud.room.manyBody', { computer, max, names: names.length > 1 ? `${names.slice(0, -1).join('، ')} و${names[names.length - 1]}` : (names[0] ?? '') }),
  };
}
