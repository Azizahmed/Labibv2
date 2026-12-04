/**
 * LABIB: the cloud's two chat notices in the window's language (labib.ft.notice.*): the launch bonus spent or ended
 * (chat-core `creditNotice`) and Claude being set up on the cloud computer (`agentSetupNotice`). English is theirs.
 */
import { agentSetupNotice, creditNotice, getLocale, t, type AgentSetupLike } from '@appubot/chat-core';
import { dateWords } from '@labib/ui/accountPages';
import { iso } from '@labib/ui/appWords';

type Credit = Parameters<typeof creditNotice>[0];

export function creditNoticeWords(c: Credit, now: number, lang: string = getLocale()): { title: string; detail: string } {
  if (lang !== 'ar') return creditNotice(c, now);
  if (c.ended) return { title: t('labib.ft.notice.bonusEnded'), detail: t('labib.ft.notice.bonusEndedLine') };
  return { title: t('labib.ft.notice.bonusUsed'), detail: t('labib.ft.notice.bonusUsedLine', { date: iso(dateWords(c.resetsAt, now), lang) }) };
}

export function agentSetupNoticeWords(setup: AgentSetupLike | undefined, providerId: string | undefined, now: number, lang: string = getLocale()): ReturnType<typeof agentSetupNotice> {
  const en = agentSetupNotice(setup, providerId, now);
  if (lang !== 'ar' || !en || !setup) return en;
  if (setup.state === 'failed') return { ...en, title: t('labib.ft.notice.setupFailed'), detail: t('labib.ft.notice.setupFailedLine') };
  if (setup.state === 'retrying') {
    const secs = setup.retryAt ? Math.max(0, Math.ceil((setup.retryAt - now) / 1000)) : 0;
    return { ...en, title: t('labib.ft.notice.settingUp'), detail: secs > 0 ? t('labib.ft.notice.retryIn', { s: String(secs) }) : t('labib.ft.notice.retryNow') };
  }
  return { ...en, title: t('labib.ft.notice.settingUp'), detail: t('labib.ft.notice.gettingReady') };
}
