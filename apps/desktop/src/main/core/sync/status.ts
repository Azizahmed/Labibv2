/** LABIB: one Labib on several computers, as the app shows it (docs/SYNC-PLAN.md, Phase 5). */
import type { SyncStatus } from '@appubot/protocol';
import type { CoreCtx } from '../context';

export function syncStatus(ctx: CoreCtx): SyncStatus {
  const { s, deps } = ctx;
  if (!s.sync) return { on: false, one: false };
  // the cloud computer is one of several copies once a computer shares the lease with it
  const one = deps.cloud ? !!s.runner?.holder : !!s.firstMerge?.done && !!s.cloudAccount?.connection();
  const h = one ? s.runner?.holder : null;
  const waiting = !one && !deps.cloud ? s.cloudSync?.waiting ?? undefined : undefined;
  const merged = s.firstMerge?.status();
  // LABIB: a computer with a home shows when its copy was taken, one of several or not
  const lastAt = one || s.home?.known ? s.cloudSync?.lastAt : undefined;
  // LABIB: where Labib works (docs/HOME-DESIGN.md). The cloud computer says it too, as the lease's answers name it: a
  // phone paired only with it reads it there
  const said = deps.cloud ? s.runner?.home : undefined;
  const home = said ? { home: { where: said.where, here: said.where === 'cloud', ...(said.where === 'computer' && said.name ? { name: said.name } : {}) } } : s.home?.status() ?? {};
  // named after the cloud computer's copy, which each of the person's computers knows
  const labib = deps.cloud ? s.sync.node : one ? s.firstMerge?.cloud : undefined;
  const big = s.sync.tooBig(); // LABIB: files too big to copy, which stay where they are
  return {
    on: true, one, ...(labib ? { labib } : {}),
    ...(h ? { runs: { where: h.where, here: !!s.runner?.mine, ...(h.name ? { name: h.name } : {}) } } : {}),
    ...(waiting ? { waiting } : {}), ...(lastAt ? { lastAt } : {}), ...(merged ? { merged } : {}), ...(big.count ? { tooBig: big } : {}), ...home,
  };
}
