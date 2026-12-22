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
  const lastAt = one ? s.cloudSync?.lastAt : undefined;
  // named after the cloud computer's copy, which each of the person's computers knows
  const labib = deps.cloud ? s.sync.node : one ? s.firstMerge?.cloud : undefined;
  return {
    on: true, one, ...(labib ? { labib } : {}),
    ...(h ? { runs: { where: h.where, here: !!s.runner?.mine, ...(h.name ? { name: h.name } : {}) } } : {}),
    ...(waiting ? { waiting } : {}), ...(lastAt ? { lastAt } : {}), ...(merged ? { merged } : {}),
  };
}
