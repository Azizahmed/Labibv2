/**
 * The sealed shelf (docs/SYNC-PLAN.md, Phase 4): the newest secrets of an account's one Labib (its channels' tokens,
 * agents' keys, the Vault, the sign-ins of its apps), as one text its copies sealed with a key this server never has.
 * It is for the copy that wakes when the other is gone: many sign-ins change with every renewal, and one renewed with
 * last night's token can end for good. This server keeps the text and its number and can read nothing in it.
 *
 * A copy writes with the number it last read (`rev`). When another wrote meanwhile it gets that text instead, takes it
 * in and writes again, so neither's change is lost.
 */
import type { CloudSealed, CloudSealedRequestSchema } from '@appubot/protocol';
import type { z } from 'zod';
import { computerIdFromBackendToken, type Ctx } from '../context';
import { E } from '../errors';

type Ask = z.output<typeof CloudSealedRequestSchema>;

export class SealedService {
  constructor(private ctx: Ctx) {}

  /** one of the person's own computers, by its session */
  async computer(accountId: string, ask: Ask): Promise<CloudSealed> {
    const now = this.ctx.clock();
    let stored = false;
    const row = await this.ctx.repo.changeSealed({ id: accountId, rev: 0, data: '', updatedAt: now }, (r) => {
      stored = ask.data !== undefined && ask.rev === r.rev;
      return stored ? { rev: r.rev + 1, data: ask.data!, updatedAt: now } : null;
    });
    return { rev: row.rev, stored, ...(!stored && row.rev > 0 && row.rev !== ask.rev ? { data: row.data } : {}) };
  }

  /** the account's cloud computer, by its own token (a team's isn't one person's: it has none) */
  async cloud(bearer: string | null, ask: Ask): Promise<CloudSealed> {
    const id = bearer ? computerIdFromBackendToken(this.ctx, bearer) : null;
    const c = id ? await this.ctx.repo.computers.get(id) : undefined;
    if (!c || c.state === 'deleted') throw E.unauthorized('Unknown computer.');
    if (c.ownerKind !== 'account') throw E.notFound('A team’s computer keeps no sealed secrets.');
    return this.computer(c.ownerId, ask);
  }
}
