/**
 * LABIB (2026-12-09, after the launch gift was removed in ffac499): a person's own computer that took the free Claude
 * day may still have bots, threads, groups or the agent for new bots set to the gift's agent
 * (`claude-code@appubot-ai`). That agent is gone, so every turn there failed. At start they are moved back, once (what
 * moved is no longer on it, so a later start finds nothing):
 *
 * - each bot back on what it used before the gift, from `promo.json`'s restore record when that agent is still here;
 *   otherwise on the agent for new bots (the restore record's when Settings' own is the gift), else Claude Code;
 * - the agent for new bots, when it was the gift, back on the restore record's, else Claude Code;
 * - a group set to it back on each bot's own agent; a thread left on it follows its bot.
 *
 * Never on a cloud computer: there the same id is the plan's Labib AI agent, real while the plan has credit. The
 * person's files stay where they are (`promo.json` and `cloud-credit.json` are only read, never changed or removed).
 * The log says how many moved and where, with no names or tokens.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPUBOT_AI_PROVIDER_ID } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { systemDirOf } from '../context';
import { errMsg } from '../util';

const GIFT = APPUBOT_AI_PROVIDER_ID;
const CLAUDE = 'claude-code';

interface Was { providerId: string; modelId?: string; fast?: boolean }
/** what `promo.json` kept to put things back (written by the removed PromoService) */
interface Restore { defaultProviderId?: string; defaultModelId?: string; bots?: Record<string, Was> }

/** the restore record in `<dataDir>/system/promo.json`, if the file is there and readable */
export function readGiftRestore(ctx: CoreCtx): Restore | null {
  const file = join(systemDirOf(ctx.paths), 'promo.json');
  try {
    if (!existsSync(file)) return null;
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { restore?: Restore };
    return raw && typeof raw.restore === 'object' && raw.restore ? raw.restore : null;
  } catch (e) {
    ctx.log.warn('gift leftovers: reading promo.json failed', errMsg(e));
    return null;
  }
}

/** Moves everything left on the removed gift's agent back (see above). How many bots moved. */
export function moveOffRemovedGift(ctx: CoreCtx): number {
  if (ctx.deps.cloud) return 0;
  const s = ctx.s;
  const bots = s.bots.list();
  const groups = (() => { try { return s.groups.list(); } catch { return []; } })();
  const strayThreads = s.threads.list({ limit: 100_000 }).filter((t) => t.providerId === GIFT);
  const settings = s.settings.get();
  if (!bots.some((b) => b.providerId === GIFT) && !groups.some((g) => g.providerId === GIFT) && !strayThreads.length && settings.defaultProviderId !== GIFT) return 0;

  const restore = readGiftRestore(ctx) ?? {};
  const known = new Set(s.providers.list().map((p) => p.id));
  const usable = (id: string | undefined): id is string => !!id && id !== GIFT && known.has(id);

  // the agent for new bots first: the bots with no past go there
  let dflt = { providerId: settings.defaultProviderId, modelId: settings.defaultModelId ?? '' };
  if (!usable(dflt.providerId)) {
    dflt = usable(restore.defaultProviderId) ? { providerId: restore.defaultProviderId, modelId: restore.defaultModelId ?? '' } : { providerId: CLAUDE, modelId: '' };
    if (settings.defaultProviderId === GIFT) {
      try { s.settings.update({ defaultProviderId: dflt.providerId, defaultModelId: dflt.modelId }); } catch (e) { ctx.log.warn('gift leftovers: putting the agent for new bots back failed', errMsg(e)); }
      ctx.log.info(`gift leftovers: the agent for new bots is back on ${dflt.providerId}`);
    }
  }

  let fromRecord = 0, toDefault = 0;
  for (const b of bots) {
    if (b.providerId !== GIFT) continue;
    const was = restore.bots?.[b.id];
    const to = was && usable(was.providerId) ? { providerId: was.providerId, modelId: was.modelId ?? '', fast: !!was.fast } : { ...dflt, fast: false };
    try {
      s.bots.update(b.id, { providerId: to.providerId, modelId: to.modelId, ...(to.fast ? { fast: true } : {}) });
      if (to.providerId === was?.providerId) fromRecord += 1; else toDefault += 1;
    } catch (e) { ctx.log.warn(`gift leftovers: moving bot ${b.id} to ${to.providerId} failed`, errMsg(e)); }
  }
  for (const g of groups) {
    if (g.providerId !== GIFT) continue;
    try { s.groups.update(g.id, { providerId: '' }); } catch (e) { ctx.log.warn(`gift leftovers: putting group ${g.id} back on its bots’ own agents failed`, errMsg(e)); }
  }
  // a thread still on it (its bot already elsewhere) follows its bot
  for (const botId of new Set(strayThreads.map((t) => t.botId))) {
    const bot = s.bots.get(botId);
    if (bot && bot.providerId !== GIFT) void s.chat.switchProvider(bot).catch((e) => ctx.log.warn(`gift leftovers: moving bot ${botId}’s threads failed`, errMsg(e)));
  }
  const moved = fromRecord + toDefault;
  if (moved) ctx.log.info(`gift leftovers: ${moved} bots moved off the removed gift's agent (${fromRecord} back on what they used, ${toDefault} on ${dflt.providerId})`);
  return moved;
}
