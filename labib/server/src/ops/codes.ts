import type { Ctx } from '../context';
import type { AccountRow, OpsRecordRow } from '../db/tables';
import { UniqueViolation } from '../db/table';
import { E } from '../errors';

/**
 * Discount codes (`code` records): one gives Starter monthly at its own price for some months. A person types it on their
 * account page and it waits for their checkout, which works like the pre-launch offer (services/offer.ts). One person uses
 * a code once.
 */
export interface CodeOffer { id: string; priceHalalas: number; months: number }

const claimId = (r: OpsRecordRow, accountId: string): string => `code:${r.id}:${accountId}`;
const live = (r: OpsRecordRow, now: number): boolean => r.status === 'active' && (r.dueAt === null || r.dueAt > now) && r.amount !== null && r.amount > 0 && Number(r.data.months) > 0;

const usedUp = async (ctx: Ctx, r: OpsRecordRow, accountId: string): Promise<boolean> => (await ctx.repo.payments.find({ accountId, status: 'approved' })).some((p) => p.meta.code === r.id);

/** keep a code for this person's next checkout; every reason it can't be is one answer, so codes can't be guessed at */
export async function claimCode(ctx: Ctx, a: AccountRow, typed: string): Promise<{ priceHalalas: number; months: number }> {
  const now = ctx.clock(), name = typed.trim().toLowerCase();
  const no = () => E.invalid('That code doesn’t work. Check it, or it may have ended.');
  const r = (await ctx.repo.opsRecords.find({ kind: 'code', status: 'active' })).find((x) => x.data.code === name);
  if (!r || !live(r, now) || (await usedUp(ctx, r, a.id))) throw no();
  if (!(await ctx.repo.opsEvents.get(claimId(r, a.id)))) {
    const uses = Number(r.data.uses ?? 0);
    if (uses > 0 && (await ctx.repo.opsEvents.count({ recordId: r.id, by: 'customer' })) >= uses) throw no();
    try { await ctx.repo.opsEvents.insert({ id: claimId(r, a.id), recordId: r.id, at: now, by: 'customer', kind: 'change', text: '', data: { accountId: a.id } }); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
  }
  return { priceHalalas: r.amount!, months: Number(r.data.months) };
}

/** the cheapest code this person keeps that still works; null: none */
export async function codeOf(ctx: Ctx, accountId: string): Promise<CodeOffer | null> {
  const now = ctx.clock();
  let best: CodeOffer | null = null;
  for (const r of await ctx.repo.opsRecords.find({ kind: 'code', status: 'active' })) {
    if (!live(r, now) || !(await ctx.repo.opsEvents.get(claimId(r, accountId))) || (await usedUp(ctx, r, accountId))) continue;
    if (!best || r.amount! < best.priceHalalas) best = { id: r.id, priceHalalas: r.amount!, months: Number(r.data.months) };
  }
  return best;
}
